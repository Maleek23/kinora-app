import { randomBytes } from "node:crypto";
import { sql } from "drizzle-orm";
import { db } from "../../core/db";
import { JsonFile, rowsOf } from "../../core/jsonFile";

/**
 * Shared rolls: friends join one roll through an invite link and add frames
 * to it. Nobody sees any frame (their own included) until the roll develops,
 * at the time the host picked or when the host develops it early. Then
 * everyone in the roll sees every frame through the roll's one look.
 *
 * Frames are the one other place (besides community posts) where photos
 * upload, and only the ones a person adds to a roll. Postgres when
 * DATABASE_URL is set (tables created here), else a JSON file.
 */

export interface SharedRoll {
  id: string;
  /** Invite code in the join link; unguessable. */
  code: string;
  ownerId: number;
  name: string;
  /** The roll's look (a Kinora look id): every frame develops through it. */
  look: string;
  /** Exposures on the roll: 12, 24 or 36. */
  size: number;
  /** When it develops; null = when the host says. */
  developAt: number | null;
  /** Set when the host develops it early (or it's marked developed). */
  developedAt: number | null;
  createdAt: number;
  /** When the "it developed" emails went out (set before sending, so they go once). */
  notifiedAt?: number | null;
}
/** "Roll again with the same people": someone from an earlier roll asked you to this one. */
export interface RollInvite { rollId: string; userId: number; invitedBy: number; fromRollId: string; createdAt: number }
export interface RollMember { rollId: string; userId: number; joinedAt: number; /** When they first opened the developed roll. */ seenDevelopedAt?: number | null }
export interface RollFrame {
  id: string; rollId: string; userId: number; key: string; width: number; height: number; createdAt: number;
  /** A small copy for the roll's grid (about 40 KB instead of about 370 KB); older frames have none. */
  thumbKey?: string | null;
}
/** Every media key a frame uses (the photo and its thumbnail). */
export const frameKeys = (f: Pick<RollFrame, "key" | "thumbKey">) => (f.thumbKey ? [f.key, f.thumbKey] : [f.key]);

export const ROLL_SIZES = [12, 24, 36] as const;
export const MAX_MEMBERS = 20;

/** Developed: the host developed it, or its develop time has passed. */
export const isDeveloped = (r: Pick<SharedRoll, "developAt" | "developedAt">, now = Date.now()) =>
  r.developedAt != null || (r.developAt != null && r.developAt <= now);

/** When it developed (or will), for display; null while it waits for the host. */
export const developTime = (r: Pick<SharedRoll, "developAt" | "developedAt">) => r.developedAt ?? r.developAt;

const id = (n: number) => randomBytes(n).toString("base64url").replace(/[^a-zA-Z0-9]/g, "x");
export const newRollId = () => id(9);
export const newFrameId = () => id(9);
/** 12 lowercase letters and digits: easy to read out, about 62 bits. */
export const newInviteCode = () => {
  const abc = "abcdefghjkmnpqrstuvwxyz23456789";
  const b = randomBytes(12);
  return Array.from(b, (x) => abc[x % abc.length]).join("");
};

export interface RollStore {
  create(r: SharedRoll): Promise<void>;
  get(id: string): Promise<SharedRoll | null>;
  byCode(code: string): Promise<SharedRoll | null>;
  update(r: SharedRoll): Promise<void>;
  /** Deletes the roll, members and frames; returns the frames' media keys. */
  remove(id: string): Promise<string[]>;
  members(rollId: string): Promise<RollMember[]>;
  isMember(rollId: string, userId: number): Promise<boolean>;
  addMember(rollId: string, userId: number): Promise<void>;
  /** Removes a member and their frames; returns those frames' media keys. */
  removeMember(rollId: string, userId: number): Promise<string[]>;
  rollsFor(userId: number): Promise<SharedRoll[]>;
  frames(rollId: string): Promise<RollFrame[]>;
  frameCount(rollId: string): Promise<number>;
  /** Adds the frame if the roll has room; false when it's full. */
  addFrame(f: RollFrame, size: number): Promise<boolean>;
  getFrame(id: string): Promise<RollFrame | null>;
  removeFrame(id: string): Promise<void>;
  /** Account deletion: rolls they host (whole), their memberships and frames. Returns media keys. */
  detachUser(userId: number): Promise<string[]>;
  /** They opened the developed roll (first time only is kept). */
  markSeen(rollId: string, userId: number, at: number): Promise<void>;
  /** Claims the roll's develop notice: true for exactly one caller, ever. */
  claimNotify(rollId: string, at: number): Promise<boolean>;
  /** Developed rolls (since `since`) whose notice hasn't gone out. */
  dueForNotify(now: number, since: number): Promise<SharedRoll[]>;
  /** Invites to a roll for people from an earlier roll (skips anyone already invited). */
  addInvites(invites: RollInvite[]): Promise<void>;
  invitesFor(userId: number): Promise<RollInvite[]>;
  getInvite(rollId: string, userId: number): Promise<RollInvite | null>;
  removeInvite(rollId: string, userId: number): Promise<void>;
}

// ---------------------------------------------------------------- file store

type FileShape = { rolls: SharedRoll[]; members: RollMember[]; frames: RollFrame[]; invites: RollInvite[] };

class FileRolls implements RollStore {
  private f = new JsonFile<FileShape>("rolls.json", () => ({ rolls: [], members: [], frames: [], invites: [] }));
  private get d() { return this.f.data; }
  async create(r: SharedRoll) { this.d.rolls.push(r); this.f.save(); }
  async get(id: string) { return this.d.rolls.find((r) => r.id === id) ?? null; }
  async byCode(code: string) { return this.d.rolls.find((r) => r.code === code) ?? null; }
  async update(r: SharedRoll) { const i = this.d.rolls.findIndex((x) => x.id === r.id); if (i >= 0) { this.d.rolls[i] = r; this.f.save(); } }
  async remove(id: string) {
    const keys = this.d.frames.filter((f) => f.rollId === id).flatMap(frameKeys);
    this.d.frames = this.d.frames.filter((f) => f.rollId !== id);
    this.d.members = this.d.members.filter((m) => m.rollId !== id);
    this.d.invites = this.d.invites.filter((x) => x.rollId !== id);
    this.d.rolls = this.d.rolls.filter((r) => r.id !== id);
    this.f.save(true);
    return keys;
  }
  async members(rollId: string) { return this.d.members.filter((m) => m.rollId === rollId).sort((a, b) => a.joinedAt - b.joinedAt); }
  async isMember(rollId: string, userId: number) { return this.d.members.some((m) => m.rollId === rollId && m.userId === userId); }
  async addMember(rollId: string, userId: number) { if (!(await this.isMember(rollId, userId))) { this.d.members.push({ rollId, userId, joinedAt: Date.now() }); this.f.save(); } }
  async removeMember(rollId: string, userId: number) {
    const keys = this.d.frames.filter((f) => f.rollId === rollId && f.userId === userId).flatMap(frameKeys);
    this.d.frames = this.d.frames.filter((f) => !(f.rollId === rollId && f.userId === userId));
    this.d.members = this.d.members.filter((m) => !(m.rollId === rollId && m.userId === userId));
    this.f.save(true);
    return keys;
  }
  async rollsFor(userId: number) {
    const ids = new Set(this.d.members.filter((m) => m.userId === userId).map((m) => m.rollId));
    return this.d.rolls.filter((r) => ids.has(r.id)).sort((a, b) => b.createdAt - a.createdAt);
  }
  async frames(rollId: string) { return this.d.frames.filter((f) => f.rollId === rollId).sort((a, b) => a.createdAt - b.createdAt); }
  async frameCount(rollId: string) { return this.d.frames.filter((f) => f.rollId === rollId).length; }
  async addFrame(f: RollFrame, size: number) {
    if ((await this.frameCount(f.rollId)) >= size) return false;
    this.d.frames.push(f); this.f.save();
    return true;
  }
  async getFrame(id: string) { return this.d.frames.find((f) => f.id === id) ?? null; }
  async removeFrame(id: string) { this.d.frames = this.d.frames.filter((f) => f.id !== id); this.f.save(); }
  async detachUser(userId: number) {
    const keys: string[] = [];
    for (const r of this.d.rolls.filter((x) => x.ownerId === userId)) keys.push(...(await this.remove(r.id)));
    for (const m of this.d.members.filter((x) => x.userId === userId)) keys.push(...(await this.removeMember(m.rollId, userId)));
    this.d.invites = this.d.invites.filter((x) => x.userId !== userId && x.invitedBy !== userId); this.f.save(true);
    return keys;
  }
  async markSeen(rollId: string, userId: number, at: number) {
    const m = this.d.members.find((x) => x.rollId === rollId && x.userId === userId);
    if (m && !m.seenDevelopedAt) { m.seenDevelopedAt = at; this.f.save(); }
  }
  async claimNotify(rollId: string, at: number) {
    const r = this.d.rolls.find((x) => x.id === rollId);
    if (!r || r.notifiedAt) return false;
    r.notifiedAt = at; this.f.save(true);
    return true;
  }
  async dueForNotify(now: number, since: number) {
    return this.d.rolls.filter((r) => !r.notifiedAt && isDeveloped(r, now) && (developTime(r) ?? 0) >= since);
  }
  async addInvites(list: RollInvite[]) {
    for (const x of list) if (!this.d.invites.some((y) => y.rollId === x.rollId && y.userId === x.userId)) this.d.invites.push(x);
    this.f.save();
  }
  async invitesFor(userId: number) { return this.d.invites.filter((x) => x.userId === userId).sort((a, b) => b.createdAt - a.createdAt); }
  async getInvite(rollId: string, userId: number) { return this.d.invites.find((x) => x.rollId === rollId && x.userId === userId) ?? null; }
  async removeInvite(rollId: string, userId: number) { this.d.invites = this.d.invites.filter((x) => !(x.rollId === rollId && x.userId === userId)); this.f.save(); }
}

// ---------------------------------------------------------------- Postgres store

const toRoll = (x: Record<string, unknown>): SharedRoll => ({
  id: String(x.id), code: String(x.code), ownerId: Number(x.owner_id), name: String(x.name), look: String(x.look), size: Number(x.size),
  developAt: x.develop_at == null ? null : Number(x.develop_at), developedAt: x.developed_at == null ? null : Number(x.developed_at), createdAt: Number(x.created_at),
  notifiedAt: x.notified_at == null ? null : Number(x.notified_at),
});
const toFrame = (x: Record<string, unknown>): RollFrame => ({
  id: String(x.id), rollId: String(x.roll_id), userId: Number(x.user_id), key: String(x.key), width: Number(x.width), height: Number(x.height), createdAt: Number(x.created_at), thumbKey: x.thumb_key == null ? null : String(x.thumb_key),
});

const toInvite = (x: Record<string, unknown>): RollInvite => ({ rollId: String(x.roll_id), userId: Number(x.user_id), invitedBy: Number(x.invited_by), fromRollId: String(x.from_roll_id), createdAt: Number(x.created_at) });

class DbRolls implements RollStore {
  private ready: Promise<void> | null = null;
  private ensure() {
    return (this.ready ??= (async () => {
      await db.execute(sql`CREATE TABLE IF NOT EXISTS shared_rolls (id text PRIMARY KEY, code text NOT NULL UNIQUE, owner_id integer NOT NULL, name text NOT NULL, look text NOT NULL, size integer NOT NULL, develop_at bigint, developed_at bigint, created_at bigint NOT NULL)`);
      await db.execute(sql`CREATE TABLE IF NOT EXISTS shared_roll_members (roll_id text NOT NULL, user_id integer NOT NULL, joined_at bigint NOT NULL, PRIMARY KEY (roll_id, user_id))`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS shared_roll_members_user ON shared_roll_members (user_id)`);
      await db.execute(sql`CREATE TABLE IF NOT EXISTS shared_roll_frames (id text PRIMARY KEY, roll_id text NOT NULL, user_id integer NOT NULL, key text NOT NULL, width integer NOT NULL, height integer NOT NULL, created_at bigint NOT NULL)`);
      await db.execute(sql`ALTER TABLE shared_roll_frames ADD COLUMN IF NOT EXISTS thumb_key text`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS shared_roll_frames_roll ON shared_roll_frames (roll_id, created_at)`);
      await db.execute(sql`CREATE TABLE IF NOT EXISTS shared_roll_invites (roll_id text NOT NULL, user_id integer NOT NULL, invited_by integer NOT NULL, from_roll_id text NOT NULL, created_at bigint NOT NULL, PRIMARY KEY (roll_id, user_id))`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS shared_roll_invites_user ON shared_roll_invites (user_id)`);
      await db.execute(sql`ALTER TABLE shared_rolls ADD COLUMN IF NOT EXISTS notified_at bigint`);
      await db.execute(sql`ALTER TABLE shared_roll_members ADD COLUMN IF NOT EXISTS seen_developed_at bigint`);
    })());
  }
  async create(r: SharedRoll) {
    await this.ensure();
    await db.execute(sql`INSERT INTO shared_rolls (id, code, owner_id, name, look, size, develop_at, developed_at, created_at) VALUES (${r.id}, ${r.code}, ${r.ownerId}, ${r.name}, ${r.look}, ${r.size}, ${r.developAt}, ${r.developedAt}, ${r.createdAt})`);
  }
  async get(id: string) { await this.ensure(); const r = rowsOf(await db.execute(sql`SELECT * FROM shared_rolls WHERE id = ${id}`)); return r[0] ? toRoll(r[0]) : null; }
  async byCode(code: string) { await this.ensure(); const r = rowsOf(await db.execute(sql`SELECT * FROM shared_rolls WHERE code = ${code}`)); return r[0] ? toRoll(r[0]) : null; }
  async update(r: SharedRoll) {
    await this.ensure();
    await db.execute(sql`UPDATE shared_rolls SET name = ${r.name}, look = ${r.look}, develop_at = ${r.developAt}, developed_at = ${r.developedAt} WHERE id = ${r.id}`);
  }
  async remove(id: string) {
    await this.ensure();
    const keys = rowsOf(await db.execute(sql`DELETE FROM shared_roll_frames WHERE roll_id = ${id} RETURNING key, thumb_key`)).flatMap((x) => frameKeys({ key: String(x.key), thumbKey: x.thumb_key == null ? null : String(x.thumb_key) }));
    await db.execute(sql`DELETE FROM shared_roll_members WHERE roll_id = ${id}`);
    await db.execute(sql`DELETE FROM shared_roll_invites WHERE roll_id = ${id}`);
    await db.execute(sql`DELETE FROM shared_rolls WHERE id = ${id}`);
    return keys;
  }
  async members(rollId: string) {
    await this.ensure();
    return rowsOf(await db.execute(sql`SELECT * FROM shared_roll_members WHERE roll_id = ${rollId} ORDER BY joined_at`)).map((x) => ({ rollId: String(x.roll_id), userId: Number(x.user_id), joinedAt: Number(x.joined_at), seenDevelopedAt: x.seen_developed_at == null ? null : Number(x.seen_developed_at) }));
  }
  async isMember(rollId: string, userId: number) { await this.ensure(); return rowsOf(await db.execute(sql`SELECT 1 FROM shared_roll_members WHERE roll_id = ${rollId} AND user_id = ${userId}`)).length > 0; }
  async addMember(rollId: string, userId: number) { await this.ensure(); await db.execute(sql`INSERT INTO shared_roll_members (roll_id, user_id, joined_at) VALUES (${rollId}, ${userId}, ${Date.now()}) ON CONFLICT DO NOTHING`); }
  async removeMember(rollId: string, userId: number) {
    await this.ensure();
    const keys = rowsOf(await db.execute(sql`DELETE FROM shared_roll_frames WHERE roll_id = ${rollId} AND user_id = ${userId} RETURNING key, thumb_key`)).flatMap((x) => frameKeys({ key: String(x.key), thumbKey: x.thumb_key == null ? null : String(x.thumb_key) }));
    await db.execute(sql`DELETE FROM shared_roll_members WHERE roll_id = ${rollId} AND user_id = ${userId}`);
    return keys;
  }
  async rollsFor(userId: number) {
    await this.ensure();
    return rowsOf(await db.execute(sql`SELECT r.* FROM shared_rolls r JOIN shared_roll_members m ON m.roll_id = r.id WHERE m.user_id = ${userId} ORDER BY r.created_at DESC`)).map(toRoll);
  }
  async frames(rollId: string) { await this.ensure(); return rowsOf(await db.execute(sql`SELECT * FROM shared_roll_frames WHERE roll_id = ${rollId} ORDER BY created_at`)).map(toFrame); }
  async frameCount(rollId: string) { await this.ensure(); const r = rowsOf(await db.execute(sql`SELECT count(*)::int AS n FROM shared_roll_frames WHERE roll_id = ${rollId}`)); return Number(r[0]?.n ?? 0); }
  async addFrame(f: RollFrame, size: number) {
    await this.ensure();
    // One statement: inserts only while the roll has room, so two people adding at once can't overfill it.
    const r = rowsOf(await db.execute(sql`INSERT INTO shared_roll_frames (id, roll_id, user_id, key, width, height, created_at, thumb_key)
      SELECT ${f.id}, ${f.rollId}, ${f.userId}, ${f.key}, ${f.width}, ${f.height}, ${f.createdAt}, ${f.thumbKey ?? null}
      WHERE (SELECT count(*) FROM shared_roll_frames WHERE roll_id = ${f.rollId}) < ${size} RETURNING id`));
    return r.length > 0;
  }
  async getFrame(id: string) { await this.ensure(); const r = rowsOf(await db.execute(sql`SELECT * FROM shared_roll_frames WHERE id = ${id}`)); return r[0] ? toFrame(r[0]) : null; }
  async removeFrame(id: string) { await this.ensure(); await db.execute(sql`DELETE FROM shared_roll_frames WHERE id = ${id}`); }
  async detachUser(userId: number) {
    await this.ensure();
    const keys: string[] = [];
    const owned = rowsOf(await db.execute(sql`SELECT id FROM shared_rolls WHERE owner_id = ${userId}`));
    for (const x of owned) keys.push(...(await this.remove(String(x.id))));
    const mine = rowsOf(await db.execute(sql`SELECT roll_id FROM shared_roll_members WHERE user_id = ${userId}`));
    for (const x of mine) keys.push(...(await this.removeMember(String(x.roll_id), userId)));
    keys.push(...rowsOf(await db.execute(sql`DELETE FROM shared_roll_frames WHERE user_id = ${userId} RETURNING key, thumb_key`)).flatMap((x) => frameKeys({ key: String(x.key), thumbKey: x.thumb_key == null ? null : String(x.thumb_key) })));
    await db.execute(sql`DELETE FROM shared_roll_invites WHERE user_id = ${userId} OR invited_by = ${userId}`);
    return keys;
  }
  async markSeen(rollId: string, userId: number, at: number) {
    await this.ensure();
    await db.execute(sql`UPDATE shared_roll_members SET seen_developed_at = ${at} WHERE roll_id = ${rollId} AND user_id = ${userId} AND seen_developed_at IS NULL`);
  }
  async claimNotify(rollId: string, at: number) {
    await this.ensure();
    return rowsOf(await db.execute(sql`UPDATE shared_rolls SET notified_at = ${at} WHERE id = ${rollId} AND notified_at IS NULL RETURNING id`)).length > 0;
  }
  async dueForNotify(now: number, since: number) {
    await this.ensure();
    return rowsOf(await db.execute(sql`SELECT * FROM shared_rolls WHERE notified_at IS NULL
      AND ((developed_at IS NOT NULL AND developed_at >= ${since}) OR (developed_at IS NULL AND develop_at IS NOT NULL AND develop_at <= ${now} AND develop_at >= ${since}))
      ORDER BY created_at LIMIT 100`)).map(toRoll);
  }
  async addInvites(list: RollInvite[]) {
    await this.ensure();
    for (const x of list) await db.execute(sql`INSERT INTO shared_roll_invites (roll_id, user_id, invited_by, from_roll_id, created_at) VALUES (${x.rollId}, ${x.userId}, ${x.invitedBy}, ${x.fromRollId}, ${x.createdAt}) ON CONFLICT DO NOTHING`);
  }
  async invitesFor(userId: number) {
    await this.ensure();
    return rowsOf(await db.execute(sql`SELECT * FROM shared_roll_invites WHERE user_id = ${userId} ORDER BY created_at DESC`)).map(toInvite);
  }
  async getInvite(rollId: string, userId: number) {
    await this.ensure();
    const r = rowsOf(await db.execute(sql`SELECT * FROM shared_roll_invites WHERE roll_id = ${rollId} AND user_id = ${userId}`));
    return r[0] ? toInvite(r[0]) : null;
  }
  async removeInvite(rollId: string, userId: number) { await this.ensure(); await db.execute(sql`DELETE FROM shared_roll_invites WHERE roll_id = ${rollId} AND user_id = ${userId}`); }
}

export const rollStore: RollStore = db ? new DbRolls() : new FileRolls();
