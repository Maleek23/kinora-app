import { randomBytes } from "node:crypto";
import type { Express, Request, Response } from "express";
import multer from "multer";
import sharp from "sharp";
import rateLimit from "express-rate-limit";
import type { User } from "@shared/schema";
import { TIER_CONFIG, normalizeTier } from "@shared/tiers";
import { storage } from "../../core/storage";
import { isAdminEmail } from "../../core/admins";
import { requireAuth } from "../../middleware/tierGuard";
import { logger } from "../../utils/logger";
import { communityStore } from "../community/store";
import { media, validKey } from "../community/media";
import { prep } from "../community/routes";
import { notifyDeveloped, notifyRollAgain } from "./notify";
import { frameKeys, rollStore as rs, isDeveloped, developTime, newRollId, newFrameId, newInviteCode, ROLL_SIZES, MAX_MEMBERS, type SharedRoll, type RollFrame } from "./store";

/**
 * Shared rolls API.
 *
 *   POST   /api/rolls                         host a roll (name, look, size, developAt)
 *   GET    /api/rolls                         rolls you're in
 *   GET    /api/rolls/invite/:code            what an invite link is for (no sign-in needed)
 *   POST   /api/rolls/invite/:code/join       join it
 *   GET    /api/rolls/:id                     the roll, its people, and (once developed) every frame
 *   POST   /api/rolls/:id/frames              add photos (multipart "photos"), until it's full or developed
 *   DELETE /api/rolls/:id/frames/:frameId     take back your frame (the host can remove any)
 *   POST   /api/rolls/:id/develop             the host develops it now
 *   POST   /api/rolls/:id/leave               leave (your frames go with you)
 *   DELETE /api/rolls/:id/members/:userId     the host removes someone and their frames
 *   DELETE /api/rolls/:id                     the host deletes the roll and every frame
 *   GET    /api/rolls/:id/frames/:frameId/image   a frame, for people in the roll once it's developed
 *
 * Frames are resized to 2048 px and re-encoded on the server, which strips
 * EXIF, GPS and every other bit of metadata.
 */

export const FRAME_EDGE = 2048;
const LOOK_ID = /^[a-z0-9][a-z0-9-]{1,47}$/;
const DAY = 86400000;

const clean = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max) : "");

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 25 * 1024 * 1024, files: 12 },
  fileFilter: (_req, file, cb) => cb(null, /^image\/(jpeg|png|webp|heic|heif)$/.test(file.mimetype)),
});
const frameLimiter = rateLimit({ windowMs: 60 * 60 * 1000, limit: 300, standardHeaders: true, legacyHeaders: false, message: { error: "That's a lot of frames for one hour. Try again later." } });
const actLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 300, standardHeaders: true, legacyHeaders: false, message: { error: "Slow down a little." } });
const inviteLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 60, standardHeaders: true, legacyHeaders: false, message: { error: "Too many invite checks. Try again in a few minutes." } });

/** Rolls someone can host at once on their plan (admins count as Pro). */
export function hostLimit(u: Pick<User, "tier" | "email">): number {
  const tier = isAdminEmail(u.email) ? "pro" : normalizeTier(u.tier);
  return TIER_CONFIG[tier].sharedRolls;
}

/** A develop time the host can pick: from 5 minutes to 7 days ahead, or null (when the host says). */
export function checkDevelopAt(v: unknown, now = Date.now()): { ok: true; at: number | null } | { ok: false; error: string } {
  if (v === null || v === undefined || v === "") return { ok: true, at: null };
  const at = Number(v);
  if (!Number.isFinite(at)) return { ok: false, error: "That develop time doesn't look right." };
  if (at < now + 4 * 60000) return { ok: false, error: "Pick a develop time at least 5 minutes from now." };
  if (at > now + 7 * DAY) return { ok: false, error: "A roll can wait at most 7 days to develop." };
  return { ok: true, at: Math.round(at) };
}

async function personCard(userId: number) {
  const [p, u] = await Promise.all([communityStore.profileByUser(userId), storage.getUser(userId)]);
  // Email and phone stay private: people show by their community name or handle only.
  return { id: userId, name: p?.displayName || (p?.handle ? `@${p.handle}` : null), handle: p?.handle ?? null, avatarUrl: u?.avatarUrl ?? null };
}

async function summary(r: SharedRoll, viewer: User, now = Date.now()) {
  const [frames, members] = await Promise.all([rs.frames(r.id), rs.members(r.id)]);
  const developed = isDeveloped(r, now);
  const me = members.find((m) => m.userId === viewer.id);
  return {
    id: r.id, name: r.name, look: r.look, size: r.size, exposed: frames.length, members: members.length,
    developAt: r.developAt, developedAt: r.developedAt, developed, when: developTime(r),
    host: r.ownerId === viewer.id, createdAt: r.createdAt,
    /** Frames this person added. */
    myFrames: frames.filter((f) => f.userId === viewer.id).length,
    /** Developed, and they haven't opened it since. */
    unseen: developed && !!me && !me.seenDevelopedAt,
  };
}

const viewerOf = (req: Request) => req.user as User;

/** Loads the roll for someone in it, else answers 404 (a roll you're not in doesn't exist for you). */
async function memberRoll(req: Request, res: Response): Promise<SharedRoll | null> {
  const r = await rs.get(String(req.params.id));
  if (!r || !(await rs.isMember(r.id, viewerOf(req).id))) { res.status(404).json({ error: "That roll doesn't exist or you're not in it." }); return null; }
  return r;
}

const frameDto = (r: SharedRoll, f: RollFrame, viewer: User) => ({
  id: f.id, by: f.userId, mine: f.userId === viewer.id, width: f.width, height: f.height, createdAt: f.createdAt,
  url: `/api/rolls/${r.id}/frames/${f.id}/image`,
  /** The grid's small copy (falls back to the full frame for frames added before thumbnails). */
  thumb: `/api/rolls/${r.id}/frames/${f.id}/image?size=thumb`,
});

/** Long edge of the grid copy: sharp on a phone's 2-3x screen at about 160 px wide. */
export const THUMB_EDGE = 480;
/** The roll grid's copy of a frame: about a tenth of the bytes of the full one. */
export async function thumbOf(fullJpeg: Buffer): Promise<Buffer> {
  return sharp(fullJpeg).resize(THUMB_EDGE, THUMB_EDGE, { fit: "inside", withoutEnlargement: true }).jpeg({ quality: 74, mozjpeg: true }).toBuffer();
}

/** "Lagos weekend" -> "Lagos weekend 2"; "Lagos weekend 2" -> "Lagos weekend 3". */
export function nextRollName(name: string): string {
  const m = /^(.*?)\s+(\d{1,3})$/.exec(name.trim());
  return (m ? `${m[1]} ${Number(m[2]) + 1}` : `${name.trim()} 2`).slice(0, 40);
}

type Started = { roll: SharedRoll } | { status: number; error: Record<string, unknown> };
/** Checks a new roll's settings and the host's plan limit, then creates it with them as host. */
async function startRoll(u: User, b: Record<string, unknown>): Promise<Started> {
  const name = clean(b.name, 40);
  if (!name) return { status: 400, error: { error: "Give the roll a name.", field: "name" } };
  const look = clean(b.look, 48);
  if (!LOOK_ID.test(look)) return { status: 400, error: { error: "Pick a look for the roll.", field: "look" } };
  const size = Number(b.size);
  if (!(ROLL_SIZES as readonly number[]).includes(size)) return { status: 400, error: { error: "A roll has 12, 24 or 36 exposures.", field: "size" } };
  const when = checkDevelopAt(b.developAt);
  if (!when.ok) return { status: 400, error: { error: when.error, field: "developAt" } };
  const limit = hostLimit(u);
  if (limit >= 0) {
    const hosting = (await rs.rollsFor(u.id)).filter((r) => r.ownerId === u.id && !isDeveloped(r)).length;
    if (hosting >= limit) return { status: 402, error: { error: `Free hosts ${limit} roll at a time. Develop or delete it, or go Plus to host as many as you like.`, code: "roll_limit", limit } };
  }
  let code = newInviteCode();
  while (await rs.byCode(code)) code = newInviteCode();
  const roll: SharedRoll = { id: newRollId(), code, ownerId: u.id, name, look, size, developAt: when.at, developedAt: null, createdAt: Date.now() };
  await rs.create(roll);
  await rs.addMember(roll.id, u.id);
  return { roll };
}

/** Your open roll-again invites: rolls still shooting that you haven't joined. */
async function invitesFor(u: User) {
  const out = [];
  for (const inv of await rs.invitesFor(u.id)) {
    const r = await rs.get(inv.rollId);
    if (!r || isDeveloped(r) || (await rs.isMember(r.id, u.id))) continue;
    const [from, by, count, members] = await Promise.all([rs.get(inv.fromRollId), personCard(inv.invitedBy), rs.frameCount(r.id), rs.members(r.id)]);
    out.push({ id: r.id, name: r.name, look: r.look, size: r.size, exposed: count, members: members.length, when: developTime(r), from: from?.name ?? null, by: by.name, createdAt: inv.createdAt });
  }
  return out;
}

export function registerRollRoutes(app: Express) {
  app.post("/api/rolls", requireAuth, actLimiter, async (req, res) => {
    const out = await startRoll(viewerOf(req), req.body ?? {});
    if ("error" in out) return res.status(out.status).json(out.error);
    res.status(201).json({ ...(await summary(out.roll, viewerOf(req))), code: out.roll.code });
  });

  // Roll again with the same people: anyone on a developed roll starts the next one (and hosts it);
  // everyone else from that roll gets an invite to accept or decline. Nobody is added without saying yes.
  app.post("/api/rolls/:id/again", requireAuth, actLimiter, async (req, res) => {
    const old = await memberRoll(req, res); if (!old) return;
    const u = viewerOf(req);
    if (!isDeveloped(old)) return res.status(409).json({ error: "Finish this roll first: it hasn't developed yet." });
    const b = req.body ?? {};
    const out = await startRoll(u, { name: b.name ?? nextRollName(old.name), look: b.look ?? old.look, size: b.size ?? old.size, developAt: b.developAt });
    if ("error" in out) return res.status(out.status).json(out.error);
    const others = (await rs.members(old.id)).map((m) => m.userId).filter((id) => id !== u.id);
    const now = Date.now();
    await rs.addInvites(others.map((userId) => ({ rollId: out.roll.id, userId, invitedBy: u.id, fromRollId: old.id, createdAt: now })));
    void notifyRollAgain(out.roll, u.id, others, old.name).catch((e) => logger.error("[rolls] roll-again email failed", e));
    res.status(201).json({ ...(await summary(out.roll, u)), code: out.roll.code, invited: others.length });
  });

  app.post("/api/rolls/:id/accept", requireAuth, inviteLimiter, async (req, res) => {
    const u = viewerOf(req);
    const r = await rs.get(String(req.params.id));
    const inv = r ? await rs.getInvite(r.id, u.id) : null;
    if (!r || !inv) return res.status(404).json({ error: "That invite isn't there any more." });
    if (!(await rs.isMember(r.id, u.id))) {
      if ((await rs.members(r.id)).length >= MAX_MEMBERS) return res.status(409).json({ error: `This roll already has ${MAX_MEMBERS} people.` });
      await rs.addMember(r.id, u.id);
    }
    await rs.removeInvite(r.id, u.id);
    res.json(await summary(r, u));
  });

  app.post("/api/rolls/:id/decline", requireAuth, actLimiter, async (req, res) => {
    await rs.removeInvite(String(req.params.id), viewerOf(req).id);
    res.json({ ok: true });
  });

  app.get("/api/rolls", requireAuth, async (req, res) => {
    const u = viewerOf(req);
    const list = await rs.rollsFor(u.id);
    res.json({ rolls: await Promise.all(list.map((r) => summary(r, u))), invites: await invitesFor(u), hostLimit: hostLimit(u) });
  });

  // What an invite is for: enough to decide whether to join, nothing more (no frames, no people).
  app.get("/api/rolls/invite/:code", inviteLimiter, async (req, res) => {
    const r = await rs.byCode(clean(req.params.code, 24).toLowerCase());
    if (!r) return res.status(404).json({ error: "That invite link isn't valid any more." });
    const viewer = req.isAuthenticated?.() ? (req.user as User) : null;
    const [count, members, host] = await Promise.all([rs.frameCount(r.id), rs.members(r.id), personCard(r.ownerId)]);
    res.json({
      id: r.id, name: r.name, look: r.look, size: r.size, exposed: count, members: members.length, full: members.length >= MAX_MEMBERS,
      developed: isDeveloped(r), when: developTime(r), host: { name: host.name, avatarUrl: host.avatarUrl },
      joined: viewer ? members.some((m) => m.userId === viewer.id) : false,
    });
  });

  app.post("/api/rolls/invite/:code/join", requireAuth, inviteLimiter, async (req, res) => {
    const u = viewerOf(req);
    const r = await rs.byCode(clean(req.params.code, 24).toLowerCase());
    if (!r) return res.status(404).json({ error: "That invite link isn't valid any more." });
    if (!(await rs.isMember(r.id, u.id))) {
      if ((await rs.members(r.id)).length >= MAX_MEMBERS) return res.status(409).json({ error: `This roll already has ${MAX_MEMBERS} people.` });
      await rs.addMember(r.id, u.id);
    }
    res.json(await summary(r, u));
  });

  app.get("/api/rolls/:id", requireAuth, async (req, res) => {
    const r = await memberRoll(req, res); if (!r) return;
    const u = viewerOf(req);
    const now = Date.now();
    const developed = isDeveloped(r, now);
    if (developed) await rs.markSeen(r.id, u.id, now);
    const [frames, members] = await Promise.all([rs.frames(r.id), rs.members(r.id)]);
    const people = await Promise.all(members.map(async (m) => ({ ...(await personCard(m.userId)), frames: frames.filter((f) => f.userId === m.userId).length, host: m.userId === r.ownerId, me: m.userId === u.id })));
    res.json({
      ...(await summary(r, u, now)),
      code: r.code,
      people,
      mine: frames.filter((f) => f.userId === u.id).length,
      // Like film: nobody sees a frame, their own included, until the roll is developed.
      frames: developed ? frames.map((f) => frameDto(r, f, u)) : [],
    });
  });

  app.post("/api/rolls/:id/frames", requireAuth, frameLimiter, upload.array("photos", 12), async (req, res) => {
    const r = await memberRoll(req, res); if (!r) return;
    const u = viewerOf(req);
    if (isDeveloped(r)) return res.status(409).json({ error: "This roll has developed. Start a new one to keep shooting." });
    const files = (req.files as Express.Multer.File[] | undefined) ?? [];
    if (!files.length) return res.status(400).json({ error: "Add a JPEG, PNG, WebP or HEIC photo." });
    const added: string[] = [];
    let full = false, bad = 0;
    for (const file of files) {
      let img;
      try { img = await prep(file.buffer, FRAME_EDGE); } catch { bad++; continue; }
      const key = `${randomBytes(16).toString("hex")}.jpg`, thumbKey = `${randomBytes(16).toString("hex")}.jpg`;
      const frame: RollFrame = { id: newFrameId(), rollId: r.id, userId: u.id, key, thumbKey, width: img.width, height: img.height, createdAt: Date.now() };
      await media().put(key, img.data, "image/jpeg");
      await media().put(thumbKey, await thumbOf(img.data), "image/jpeg");
      if (!(await rs.addFrame(frame, r.size))) { for (const k of frameKeys(frame)) await media().remove(k); full = true; break; }
      added.push(frame.id);
    }
    const exposed = await rs.frameCount(r.id);
    if (!added.length) return res.status(full ? 409 : 400).json({ error: full ? "The roll is full." : "Those files couldn't be read as photos.", exposed, size: r.size });
    res.status(201).json({ added: added.length, skipped: files.length - added.length, full: full || exposed >= r.size, unreadable: bad, exposed, size: r.size });
  });

  app.delete("/api/rolls/:id/frames/:frameId", requireAuth, actLimiter, async (req, res) => {
    const r = await memberRoll(req, res); if (!r) return;
    const u = viewerOf(req);
    const f = await rs.getFrame(String(req.params.frameId));
    if (!f || f.rollId !== r.id) return res.status(404).json({ error: "That frame isn't on this roll." });
    if (f.userId !== u.id && r.ownerId !== u.id) return res.status(403).json({ error: "Only the person who shot it, or the host, can remove a frame." });
    await rs.removeFrame(f.id);
    for (const k of frameKeys(f)) await media().remove(k).catch(() => undefined);
    res.json({ ok: true });
  });

  app.post("/api/rolls/:id/develop", requireAuth, actLimiter, async (req, res) => {
    const r = await memberRoll(req, res); if (!r) return;
    const u = viewerOf(req);
    if (r.ownerId !== u.id) return res.status(403).json({ error: "Only the host can develop the roll early." });
    if (!isDeveloped(r)) {
      r.developedAt = Date.now(); await rs.update(r);
      // Everyone else hears it developed; the host is looking at it already.
      void notifyDeveloped(r, { except: u.id }).catch((e) => logger.error("[rolls] develop email failed", e));
    }
    res.json(await summary(r, u));
  });

  app.post("/api/rolls/:id/leave", requireAuth, actLimiter, async (req, res) => {
    const r = await memberRoll(req, res); if (!r) return;
    const u = viewerOf(req);
    if (r.ownerId === u.id) return res.status(400).json({ error: "You're hosting this roll: delete it instead." });
    const removed = (await rs.frames(r.id)).filter((f) => f.userId === u.id).length;
    const keys = await rs.removeMember(r.id, u.id);
    for (const k of keys) await media().remove(k).catch(() => undefined);
    res.json({ ok: true, removedFrames: removed });
  });

  app.delete("/api/rolls/:id/members/:userId", requireAuth, actLimiter, async (req, res) => {
    const r = await memberRoll(req, res); if (!r) return;
    const u = viewerOf(req);
    if (r.ownerId !== u.id) return res.status(403).json({ error: "Only the host can remove people." });
    const who = Number(req.params.userId);
    if (who === u.id) return res.status(400).json({ error: "You're the host: delete the roll instead." });
    if (!(await rs.isMember(r.id, who))) return res.status(404).json({ error: "They're not in this roll." });
    const removed = (await rs.frames(r.id)).filter((f) => f.userId === who).length;
    const keys = await rs.removeMember(r.id, who);
    for (const k of keys) await media().remove(k).catch(() => undefined);
    res.json({ ok: true, removedFrames: removed });
  });

  app.delete("/api/rolls/:id", requireAuth, actLimiter, async (req, res) => {
    const r = await memberRoll(req, res); if (!r) return;
    if (r.ownerId !== viewerOf(req).id) return res.status(403).json({ error: "Only the host can delete the roll." });
    const keys = await rs.remove(r.id);
    for (const k of keys) await media().remove(k).catch(() => undefined);
    res.json({ ok: true });
  });

  app.get("/api/rolls/:id/frames/:frameId/image", requireAuth, async (req, res) => {
    const r = await memberRoll(req, res); if (!r) return;
    const f = await rs.getFrame(String(req.params.frameId));
    if (!f || f.rollId !== r.id || !validKey(f.key)) return res.status(404).json({ error: "No such frame." });
    if (!isDeveloped(r)) return res.status(403).json({ error: "The roll hasn't developed yet." });
    // ?size=thumb: the grid's small copy when there is one (older frames only have the full one)
    const key = req.query.size === "thumb" && f.thumbKey && validKey(f.thumbKey) ? f.thumbKey : f.key;
    try {
      const m = await media().get(key);
      if (!m) return res.status(404).json({ error: "That frame is gone." });
      res.setHeader("Content-Type", m.type);
      res.setHeader("Cache-Control", "private, max-age=86400");
      res.setHeader("X-Content-Type-Options", "nosniff");
      res.send(m.data);
    } catch (e) {
      logger.error("Roll frame read failed", e);
      res.status(502).json({ error: "Couldn't load that frame. Try again." });
    }
  });
}

/** Account deletion: rolls they host, their memberships and every frame they added. */
export async function detachRollUser(userId: number) {
  const keys = await rs.detachUser(userId);
  for (const k of keys) await media().remove(k).catch(() => undefined);
}
