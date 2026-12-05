import { randomBytes } from "node:crypto";
import type { Express, Request, Response } from "express";
import multer from "multer";
import sharp from "sharp";
import rateLimit from "express-rate-limit";
import type { User } from "@shared/schema";
import { storage } from "../../core/storage";
import { isAdminEmail } from "../../core/admins";
import { requireAuth } from "../../middleware/tierGuard";
import { logger } from "../../utils/logger";
import { communityStore as cs, type Post, type Profile } from "./store";
import { media, validKey } from "./media";

/**
 * Community: public profiles and posts of edits people chose to share.
 *  - Profiles: @handle, display name, bio, links and avatar are public;
 *    email and phone are private (the person and admins only).
 *  - Posts: the edited photo (and optionally its original), resized and with
 *    all metadata (GPS included) stripped by the server, plus the look. Only
 *    what someone taps Post on is uploaded.
 *  - Follows: follow someone to see their posts under Following. Likes and
 *    new followers become notifications (the bell). Blocking someone also
 *    removes any follow between you.
 *  - Safety (App Store 1.2): guidelines accepted before the first post,
 *    report (3 reports hide a post until an admin looks), block, admin
 *    moderation and bans, delete your own posts, deleted with the account.
 */

export const HANDLE = /^(?=.{3,24}$)[a-z0-9](?:[a-z0-9_.]*[a-z0-9])?$/;
const RESERVED = new Set(["admin", "admins", "kinora", "support", "help", "api", "root", "team", "official", "staff", "moderator", "mod", "me", "settings", "community", "about", "null", "undefined"]);
export const REPORT_HIDE_AT = 3;
const REASONS = ["spam", "nudity", "violence", "hate", "harassment", "copyright", "other"] as const;

export function handleError(h: string): string | null {
  if (!HANDLE.test(h)) return "Handles are 3 to 24 letters, numbers, dots or underscores, starting and ending with a letter or number.";
  if (RESERVED.has(h) || h.startsWith("kinora")) return "That handle is reserved.";
  return null;
}
const clean = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, max) : "");
const cleanUrl = (v: unknown) => {
  const s = clean(v, 200); if (!s) return null;
  try { const u = new URL(/^https?:\/\//i.test(s) ? s : `https://${s}`); return u.protocol === "https:" || u.protocol === "http:" ? u.toString() : null; } catch { return null; }
};
const cleanHandle = (v: unknown) => clean(v, 40).replace(/^@/, "").toLowerCase();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 25 * 1024 * 1024, files: 2 },
  fileFilter: (_req, file, cb) => cb(null, /^image\/(jpeg|png|webp|heic|heif)$/.test(file.mimetype)),
});

const postLimiter = rateLimit({ windowMs: 60 * 60 * 1000, limit: 20, standardHeaders: true, legacyHeaders: false, message: { error: "That's a lot of posts for one hour. Try again later." } });
const actLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 300, standardHeaders: true, legacyHeaders: false, message: { error: "Slow down a little." } });

/** Resize and re-encode: strips EXIF, GPS and every other bit of metadata. */
export async function prep(buf: Buffer, edge: number) {
  const img = sharp(buf, { failOn: "error" }).rotate();
  const meta = await img.metadata();
  if (!meta.width || !meta.height || meta.width < 64 || meta.height < 64) throw new Error("That image is too small.");
  const out = await img.resize(edge, edge, { fit: "inside", withoutEnlargement: true }).jpeg({ quality: 84, mozjpeg: true }).toBuffer({ resolveWithObject: true });
  return { data: out.data, width: out.info.width, height: out.info.height };
}
const newKey = () => `${randomBytes(16).toString("hex")}.jpg`;

async function authorCard(userId: number, p: Profile | undefined) {
  const u = await storage.getUser(userId);
  return { handle: p?.handle ?? null, displayName: p?.displayName ?? null, avatarUrl: u?.avatarUrl ?? null };
}

async function dto(posts: Post[], viewer?: User) {
  const profiles = await cs.profilesFor([...new Set(posts.map((p) => p.userId))]);
  const liked = viewer ? await cs.likedBy(viewer.id, posts.map((p) => p.id)) : new Set<string>();
  const authors = new Map<number, Awaited<ReturnType<typeof authorCard>>>();
  for (const id of new Set(posts.map((p) => p.userId))) authors.set(id, await authorCard(id, profiles.get(id)));
  return posts.map((p) => ({
    id: p.id, caption: p.caption, look: p.look, lookName: p.lookName, recipe: p.recipe,
    after: `/api/community/media/${p.afterKey}`, before: p.beforeKey ? `/api/community/media/${p.beforeKey}` : null,
    width: p.width, height: p.height, createdAt: p.createdAt, likes: p.likes, liked: liked.has(p.id),
    status: p.status, mine: viewer?.id === p.userId, author: authors.get(p.userId),
  }));
}

/** Public cards (handle, name, avatar) for these accounts, in order; banned or handle-less accounts are left out. */
async function peopleCards(ids: number[]) {
  const profiles = await cs.profilesFor(ids);
  const out: { handle: string; displayName: string | null; avatarUrl: string | null }[] = [];
  for (const id of ids) {
    const p = profiles.get(id); if (!p || p.banned) continue;
    const u = await storage.getUser(id);
    out.push({ handle: p.handle, displayName: p.displayName, avatarUrl: u?.avatarUrl ?? null });
  }
  return out;
}

const viewerOf = (req: Request) => (req.isAuthenticated?.() ? (req.user as User) : undefined);

export function registerCommunityRoutes(app: Express) {
  // ---------- your own profile (private fields included) ----------
  app.get("/api/community/me", requireAuth, async (req, res) => {
    const u = req.user as User;
    const p = await cs.profileByUser(u.id);
    res.json({
      profile: p ? { ...p } : null,
      public: { bio: u.bio, website: u.website, instagram: u.instagram, avatarUrl: u.avatarUrl },
      private: { email: u.email, phone: p?.phone ?? null },
      posts: p ? await cs.postCount(u.id) : 0,
    });
  });

  app.patch("/api/community/me", requireAuth, async (req, res) => {
    const u = req.user as User;
    const cur = await cs.profileByUser(u.id);
    const b = req.body ?? {};
    const handle = b.handle !== undefined ? cleanHandle(b.handle) : cur?.handle;
    if (!handle) return res.status(400).json({ error: "Choose a handle first." });
    const err = handleError(handle);
    if (err) return res.status(400).json({ error: err, field: "handle" });
    if (handle !== cur?.handle) {
      const taken = await cs.profileByHandle(handle);
      if (taken && taken.userId !== u.id) return res.status(409).json({ error: "That handle is taken.", field: "handle" });
    }
    let phone = cur?.phone ?? null;
    if (b.phone !== undefined) {
      const ph = clean(b.phone, 24);
      if (ph && !/^\+?[0-9 ()\-.]{7,20}$/.test(ph)) return res.status(400).json({ error: "That phone number doesn't look right.", field: "phone" });
      phone = ph || null;
    }
    const next: Profile = {
      userId: u.id, handle,
      displayName: b.displayName !== undefined ? clean(b.displayName, 40) || null : cur?.displayName ?? null,
      phone,
      location: b.location !== undefined ? clean(b.location, 60) || null : cur?.location ?? null,
      tiktok: b.tiktok !== undefined ? clean(b.tiktok, 40).replace(/^@/, "") || null : cur?.tiktok ?? null,
      guidelinesAt: cur?.guidelinesAt ?? null, banned: cur?.banned ?? false, createdAt: cur?.createdAt ?? Date.now(),
    };
    try { await cs.saveProfile(next); } catch (e) {
      if (String((e as Error).message).includes("unique")) return res.status(409).json({ error: "That handle is taken.", field: "handle" });
      throw e;
    }
    const pub: Partial<Pick<User, "bio" | "website" | "instagram">> = {};
    if (b.bio !== undefined) pub.bio = clean(b.bio, 300) || null;
    if (b.website !== undefined) { const w = b.website ? cleanUrl(b.website) : null; if (b.website && !w) return res.status(400).json({ error: "That link doesn't look right.", field: "website" }); pub.website = w; }
    if (b.instagram !== undefined) pub.instagram = clean(b.instagram, 40).replace(/^@/, "") || null;
    if (Object.keys(pub).length) await storage.updateUserProfile(u.id, pub);
    res.json({ ok: true, handle });
  });

  app.post("/api/community/guidelines", requireAuth, async (req, res) => {
    const u = req.user as User;
    const cur = await cs.profileByUser(u.id);
    if (!cur) return res.status(400).json({ error: "Choose a handle first." });
    await cs.saveProfile({ ...cur, guidelinesAt: Date.now() });
    res.json({ ok: true });
  });

  // ---------- public profile ----------
  app.get("/api/community/u/:handle", async (req, res) => {
    const p = await cs.profileByHandle(cleanHandle(req.params.handle));
    if (!p || p.banned) return res.status(404).json({ error: "No one by that handle." });
    const viewer = viewerOf(req);
    if (viewer && (await cs.blockedBy(viewer.id)).includes(p.userId)) return res.json({ blocked: true, handle: p.handle });
    const u = await storage.getUser(p.userId);
    const posts = await cs.feed({ sort: "new", limit: 60, authorId: p.userId });
    const counts = await cs.followCounts(p.userId);
    const mine = viewer?.id === p.userId;
    res.json({
      handle: p.handle, displayName: p.displayName, location: p.location, tiktok: p.tiktok, joined: p.createdAt,
      bio: u?.bio ?? null, website: u?.website ?? null, instagram: u?.instagram ?? null, avatarUrl: u?.avatarUrl ?? null,
      mine, posts: await dto(posts, viewer), count: await cs.postCount(p.userId),
      followers: counts.followers, following: counts.following,
      followed: !!viewer && !mine && (await cs.isFollowing(viewer.id, p.userId)),
      followsYou: !!viewer && !mine && (await cs.isFollowing(p.userId, viewer.id)),
    });
  });

  // Followers / following lists
  app.get("/api/community/u/:handle/:list(followers|following)", async (req, res) => {
    const p = await cs.profileByHandle(cleanHandle(req.params.handle));
    if (!p || p.banned) return res.status(404).json({ error: "No one by that handle." });
    const viewer = viewerOf(req);
    const hide = new Set(viewer ? await cs.blockedBy(viewer.id) : []);
    const ids = (req.params.list === "followers" ? await cs.followerIds(p.userId) : await cs.followingIds(p.userId)).filter((id) => !hide.has(id)).slice(0, 500);
    res.json({ people: await peopleCards(ids) });
  });

  // ---------- follow ----------
  app.post("/api/community/follow/:handle", requireAuth, actLimiter, async (req, res) => {
    const u = req.user as User;
    const p = await cs.profileByHandle(cleanHandle(req.params.handle));
    if (!p || p.banned) return res.status(404).json({ error: "No one by that handle." });
    if (p.userId === u.id) return res.status(400).json({ error: "You can't follow yourself." });
    const on = req.body?.on !== false;
    if (on && (await cs.blockedBy(p.userId)).includes(u.id)) return res.status(404).json({ error: "No one by that handle." });
    const isNew = await cs.follow(u.id, p.userId, on);
    if (isNew && (await cs.profileByUser(u.id))) await cs.addNote({ userId: p.userId, kind: "follow", actorId: u.id, postId: null });
    res.json({ following: on, followers: (await cs.followCounts(p.userId)).followers });
  });

  // ---------- notifications: likes on your posts and new followers ----------
  app.get("/api/community/notifications", requireAuth, async (req, res) => {
    const u = req.user as User;
    const blocked = new Set(await cs.blockedBy(u.id));
    const notes = (await cs.notes(u.id, 60)).filter((n) => !blocked.has(n.actorId));
    const profiles = await cs.profilesFor([...new Set(notes.map((n) => n.actorId))]);
    const following = new Set(await cs.followingIds(u.id));
    const items = [];
    for (const n of notes) {
      const a = profiles.get(n.actorId); if (!a || a.banned) continue;
      const post = n.postId ? await cs.getPost(n.postId) : null;
      if (n.postId && (!post || post.status === "removed")) continue;
      items.push({
        id: n.id, kind: n.kind, at: n.createdAt, read: n.read,
        actor: { ...(await authorCard(n.actorId, a)), followed: following.has(n.actorId) },
        post: post ? { id: post.id, after: `/api/community/media/${post.afterKey}` } : null,
      });
    }
    res.json({ items, unread: items.filter((i) => !i.read).length });
  });

  app.post("/api/community/notifications/read", requireAuth, async (req, res) => {
    await cs.markNotesRead((req.user as User).id);
    res.json({ ok: true });
  });

  // ---------- feed ----------
  app.get("/api/community/feed", async (req, res) => {
    const viewer = viewerOf(req);
    const sort = req.query.sort === "top" ? "top" : "new";
    const before = Number(req.query.before) || undefined;
    const hide = viewer ? await cs.blockedBy(viewer.id) : [];
    // Following: posts from people you follow (nothing when signed out)
    const authorIds = req.query.tab === "following" ? (viewer ? await cs.followingIds(viewer.id) : []) : undefined;
    const posts = await cs.feed({ sort, before, limit: 20, authorIds, hideAuthors: hide, sinceDays: sort === "top" ? 30 : undefined });
    // Banned authors' posts are hidden too
    const profiles = await cs.profilesFor([...new Set(posts.map((p) => p.userId))]);
    res.json({ posts: await dto(posts.filter((p) => !profiles.get(p.userId)?.banned), viewer) });
  });

  app.get("/api/community/posts/:id", async (req, res) => {
    const p = await cs.getPost(req.params.id);
    const viewer = viewerOf(req);
    const admin = !!viewer && isAdminEmail(viewer.email);
    if (!p || p.status === "removed" || (p.status === "hidden" && !admin && viewer?.id !== p.userId)) return res.status(404).json({ error: "That post isn't available." });
    res.json({ post: (await dto([p], viewer))[0] });
  });

  // ---------- post ----------
  app.post("/api/community/posts", requireAuth, postLimiter, upload.fields([{ name: "after", maxCount: 1 }, { name: "before", maxCount: 1 }]), async (req: Request, res: Response) => {
    const u = req.user as User;
    const prof = await cs.profileByUser(u.id);
    if (!prof) return res.status(400).json({ error: "Choose a handle before posting.", code: "no_handle" });
    if (prof.banned) return res.status(403).json({ error: "Your account can't post to the community." });
    if (!prof.guidelinesAt) return res.status(400).json({ error: "Agree to the community guidelines first.", code: "guidelines" });
    const files = req.files as Record<string, Express.Multer.File[]> | undefined;
    const after = files?.after?.[0];
    if (!after) return res.status(400).json({ error: "Add the photo to post." });
    try {
      const a = await prep(after.buffer, 1600);
      const before = files?.before?.[0] ? await prep(files.before[0].buffer, 1080) : null;
      const afterKey = newKey(), beforeKey = before ? newKey() : null;
      await media().put(afterKey, a.data, "image/jpeg");
      if (before && beforeKey) await media().put(beforeKey, before.data, "image/jpeg");
      const recipe = clean(req.body?.recipe, 300);
      const post = await cs.createPost({
        userId: u.id, caption: clean(req.body?.caption, 280),
        look: clean(req.body?.look, 60) || null, lookName: clean(req.body?.lookName, 60) || null,
        recipe: /^[A-Za-z0-9_\-.~]{4,300}$/.test(recipe) ? recipe : null,
        afterKey, beforeKey, width: a.width, height: a.height,
      });
      res.status(201).json({ post: (await dto([post], u))[0] });
    } catch (e) {
      logger.error("Community post failed", e);
      res.status(400).json({ error: (e as Error).message?.includes("too small") ? (e as Error).message : "That image couldn't be posted. Try a JPEG or PNG." });
    }
  });

  app.delete("/api/community/posts/:id", requireAuth, async (req, res) => {
    const u = req.user as User;
    const p = await cs.getPost(req.params.id);
    if (!p) return res.status(404).json({ error: "Already gone." });
    if (p.userId !== u.id && !isAdminEmail(u.email)) return res.status(403).json({ error: "You can only delete your own posts." });
    await cs.deletePost(p.id);
    await media().remove(p.afterKey); if (p.beforeKey) await media().remove(p.beforeKey);
    res.json({ ok: true });
  });

  app.post("/api/community/posts/:id/like", requireAuth, actLimiter, async (req, res) => {
    const p = await cs.getPost(req.params.id);
    if (!p || p.status !== "live") return res.status(404).json({ error: "That post isn't available." });
    const u = req.user as User;
    const r = await cs.toggleLike(p.id, u.id);
    if (r.liked && p.userId !== u.id && (await cs.profileByUser(u.id))) await cs.addNote({ userId: p.userId, kind: "like", actorId: u.id, postId: p.id });
    res.json(r);
  });

  app.post("/api/community/posts/:id/report", requireAuth, actLimiter, async (req, res) => {
    const u = req.user as User;
    const p = await cs.getPost(req.params.id);
    if (!p || p.status === "removed") return res.status(404).json({ error: "That post isn't available." });
    if (p.userId === u.id) return res.status(400).json({ error: "You can delete your own post instead." });
    const reason = (REASONS as readonly string[]).includes(req.body?.reason) ? String(req.body.reason) : "other";
    const r = await cs.report({ postId: p.id, reporterId: u.id, reason });
    if (r.count >= REPORT_HIDE_AT && p.status === "live") await cs.setStatus(p.id, "hidden");
    res.json({ ok: true, hidden: r.count >= REPORT_HIDE_AT });
  });

  app.post("/api/community/block/:handle", requireAuth, actLimiter, async (req, res) => {
    const u = req.user as User;
    const p = await cs.profileByHandle(cleanHandle(req.params.handle));
    if (!p) return res.status(404).json({ error: "No one by that handle." });
    if (p.userId === u.id) return res.status(400).json({ error: "You can't block yourself." });
    await cs.block(u.id, p.userId, req.body?.on !== false);
    if (req.body?.on !== false) { await cs.follow(u.id, p.userId, false); await cs.follow(p.userId, u.id, false); }
    res.json({ ok: true, blocked: req.body?.on !== false });
  });

  // ---------- images (only of posts that exist) ----------
  app.get("/api/community/media/:key", async (req, res) => {
    const key = String(req.params.key);
    if (!validKey(key)) return res.sendStatus(404);
    try {
      const m = await media().get(key);
      if (!m) return res.sendStatus(404);
      res.setHeader("Content-Type", m.type);
      res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
      res.setHeader("X-Content-Type-Options", "nosniff");
      res.end(m.data);
    } catch (e) { logger.error("Community media read failed", e); res.sendStatus(502); }
  });

  // ---------- moderation (founder admin; /api/admin is gated and audited) ----------
  app.get("/api/admin/community", async (req, res) => {
    const queue = await cs.openReports();
    const posts = await dto(queue.map((q) => q.post), req.user as User);
    const authors = await cs.profilesFor(queue.map((q) => q.post.userId));
    res.json({
      queue: queue.map((q, i) => ({ post: posts[i], userId: q.post.userId, banned: !!authors.get(q.post.userId)?.banned, reports: q.reports.map((r) => ({ reason: r.reason, at: r.createdAt })) })),
      recent: await dto(await cs.feed({ sort: "new", limit: 30, includeHidden: true }), req.user as User),
    });
  });

  app.post("/api/admin/community/posts/:id", async (req, res) => {
    const p = await cs.getPost(req.params.id);
    if (!p) return res.status(404).json({ error: "No such post." });
    const action = String(req.body?.action ?? "");
    if (action === "hide") await cs.setStatus(p.id, "hidden");
    else if (action === "restore") { await cs.setStatus(p.id, "live"); await cs.resolveReports(p.id); }
    else if (action === "dismiss") await cs.resolveReports(p.id);
    else if (action === "remove") { await cs.deletePost(p.id); await media().remove(p.afterKey); if (p.beforeKey) await media().remove(p.beforeKey); }
    else return res.status(400).json({ error: "Action: hide, restore, dismiss or remove." });
    res.json({ ok: true });
  });

  app.post("/api/admin/community/users/:id", async (req, res) => {
    const id = Number(req.params.id);
    const p = await cs.profileByUser(id);
    if (!p) return res.status(404).json({ error: "No community profile for that account." });
    const ban = req.body?.action === "ban";
    if (req.body?.action !== "ban" && req.body?.action !== "unban") return res.status(400).json({ error: "Action: ban or unban." });
    await cs.saveProfile({ ...p, banned: ban });
    res.json({ ok: true, banned: ban });
  });
}

/** Account deletion: remove the person's community data and their images. */
export async function detachCommunityUser(userId: number) {
  const keys = await cs.detachUser(userId);
  for (const k of keys) await media().remove(k).catch(() => undefined);
}
