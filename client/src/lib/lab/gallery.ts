/**
 * On-device gallery for Kinora Lab. Originals are stored untouched in
 * IndexedDB next to their edit settings, so every edit stays non-destructive
 * and nothing leaves the device.
 */

import { lookOnly, type CustomLut, type LabParams } from "./pipeline";
import type { SourceInfo } from "./meta";
import { rollHidden, type LabRoll } from "./shoot";

export interface GalleryItem {
  id: string;
  name: string;
  created: number;
  blob: Blob;
  params: LabParams;
  custom?: CustomLut | null; // imported or reference-matched look, so it survives reopening
  /** What the file said about itself on import (camera, exposure, colour profile, scene light). */
  info?: SourceInfo | null;
  /** Shot on a roll in Shoot (Roll mode): frames of one roll develop together. */
  rollId?: string;
  rollName?: string;
  /** A clip in the clip diary (one a day), and its local day, YYYY-MM-DD. */
  diaryId?: string;
  diaryDate?: string;
}

const DB = "chroma-lab", STORE = "photos", EDITS = "edits", LOOKS = "looks", ROLLS = "rolls";

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 4);
    req.onupgradeneeded = () => {
      // Media and edits live in separate stores, so saving a slider change never rewrites the photo or video
      if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE, { keyPath: "id" });
      if (!req.result.objectStoreNames.contains(EDITS)) req.result.createObjectStore(EDITS, { keyPath: "id" });
      if (!req.result.objectStoreNames.contains(LOOKS)) req.result.createObjectStore(LOOKS, { keyPath: "id" });
      // Rolls at the lab (ラボ時間): when each roll was finished and when it's ready
      if (!req.result.objectStoreNames.contains(ROLLS)) req.result.createObjectStore(ROLLS, { keyPath: "id" });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>, store = STORE): Promise<T> {
  const db = await open();
  return new Promise((resolve, reject) => {
    const req = fn(db.transaction(store, mode).objectStore(store));
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export const gallery = {
  /**
   * Every photo and video, newest first. Frames of a roll still at the lab
   * (ラボ時間) are left out unless `all` is set: only Develop's own gallery,
   * which shows them as an undeveloped contact sheet, asks for those.
   */
  async list(opts: { all?: boolean } = {}): Promise<GalleryItem[]> {
    try {
      const [items, edits, rolls] = await Promise.all([
        tx<GalleryItem[]>("readonly", s => s.getAll()),
        tx<{ id: string; params: LabParams; custom?: CustomLut | null }[]>("readonly", s => s.getAll(), EDITS),
        opts.all ? Promise.resolve([] as LabRoll[]) : tx<LabRoll[]>("readonly", s => s.getAll(), ROLLS).catch(() => [] as LabRoll[]),
      ]);
      const byId = new Map(edits.map(e => [e.id, e]));
      const now = Date.now(), lab = new Map(rolls.map(r => [r.id, r]));
      return items.filter(i => opts.all || !i.rollId || !rollHidden(lab.get(i.rollId), now))
        .map(i => ({ ...i, ...(byId.get(i.id) ?? {}) })).sort((a, b) => b.created - a.created);
    } catch {
      return []; // private browsing or storage blocked: the Lab still works for this visit
    }
  },
  /** Store a new photo or video (with its starting settings). */
  put: (item: GalleryItem) => tx("readwrite", s => s.put(item)).catch(() => undefined),
  /** Update only a photo's metadata (Trips' date and location), leaving its media and starting settings alone. */
  async setInfo(id: string, info: GalleryItem["info"]) {
    try {
      const raw = await tx<GalleryItem | undefined>("readonly", s => s.get(id));
      if (raw) await tx("readwrite", s => s.put({ ...raw, info }));
    } catch { /* storage blocked: read again next time */ }
  },
  /** Save edits only; the media blob is left untouched. */
  saveEdits: (id: string, params: LabParams, custom: CustomLut | null) =>
    tx("readwrite", s => s.put({ id, params, custom }), EDITS).catch(() => undefined),
  remove: (id: string) => Promise.all([
    tx("readwrite", s => s.delete(id)).catch(() => undefined),
    tx("readwrite", s => s.delete(id), EDITS).catch(() => undefined),
  ]),
};

export function groupByDate(items: GalleryItem[]): { label: string; items: GalleryItem[] }[] {
  const day = 86400000, start = new Date(); start.setHours(0, 0, 0, 0);
  const t = start.getTime();
  const buckets: [string, (c: number) => boolean][] = [
    ["Today", c => c >= t],
    ["This week", c => c >= t - 6 * day && c < t],
    ["Earlier", c => c < t - 6 * day],
  ];
  return buckets.map(([label, test]) => ({ label, items: items.filter(i => test(i.created)) })).filter(g => g.items.length);
}

// ---------------------------------------------------------------- look library

/** A saved look: everything about the grade except the photo it was made on. */
export interface SavedLook {
  id: string;
  name: string;
  category: string;
  created: number;
  /** When this look last changed on this device (sync uses it; older rows fall back to created). */
  updatedAt?: number;
  /** Set when the look was deleted here but the tombstone is kept for sync. */
  deletedAt?: number;
  /** The .kinora format version the look was last written as. */
  version?: number;
  /** Stable hash of the look's content, for import dedupe and sync. */
  contentHash?: string;
  /** The account that owns this local row; null means local-only/anonymous. */
  ownerId?: number | null;
  params: LabParams;          // color + texture settings (crop is per-photo and ignored)
  custom?: CustomLut | null;  // imported or reference-matched LUT the look builds on
  /** A photo rendered through the look when it was saved (small JPEG data URL). */
  thumb?: string;
  /** The reference image(s) the look was built from, when it came from Look Lab. */
  refThumbs?: string[];
  /** Where the look was made. */
  origin?: "looklab" | "develop" | "copy";
}

export const DEFAULT_CATEGORIES = ["Cinematic", "Film", "Portrait", "Moody", "Black & white", "Client work"];

/**
 * SHA-256 of the look's content (not its thumbnail or timestamps), so the same
 * look imported twice can be recognised. Falls back to FNV-1a where SubtleCrypto
 * is unavailable (some private-browsing modes).
 */
async function hashLook(look: SavedLook): Promise<string> {
  const meta = new TextEncoder().encode(JSON.stringify({
    name: look.name,
    category: look.category,
    params: lookOnly(look.params),
    custom: look.custom ? { title: look.custom.title, size: look.custom.size } : null,
    origin: look.origin ?? null,
  }));
  const data = look.custom
    ? new Uint8Array(look.custom.data.buffer, look.custom.data.byteOffset, look.custom.data.byteLength)
    : new Uint8Array(0);
  const all = new Uint8Array(meta.length + data.length);
  all.set(meta); all.set(data, meta.length);
  if (globalThis.crypto?.subtle) {
    const digest = await globalThis.crypto.subtle.digest("SHA-256", all);
    return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, "0")).join("");
  }
  let h = 0x811c9dc5;
  for (const b of all) { h ^= b; h = Math.imul(h, 0x01000193); }
  return (h >>> 0).toString(16).padStart(8, "0");
}

export const library = {
  /** Live looks, newest first. Tombstones are kept out of the UI. */
  async list(): Promise<SavedLook[]> {
    try {
      return (await tx<SavedLook[]>("readonly", s => s.getAll(), LOOKS))
        .filter(l => !l.deletedAt)
        .map(l => ({ ...l, updatedAt: l.updatedAt ?? l.created, version: l.version ?? 1, ownerId: l.ownerId ?? null }))
        .sort((a, b) => b.created - a.created);
    } catch { return []; }
  },
  /** Every row, including tombstones: the sync engine's view. */
  async all(): Promise<SavedLook[]> {
    try { return await tx<SavedLook[]>("readonly", s => s.getAll(), LOOKS); }
    catch { return []; }
  },
  /** Save a look and stamp the metadata sync needs. The caller's object is updated in place. */
  async put(look: SavedLook): Promise<SavedLook> {
    const now = Date.now();
    const next: SavedLook = {
      ...look,
      updatedAt: now,
      version: look.version ?? 1,
      ownerId: look.ownerId ?? null,
      contentHash: await hashLook(look),
    };
    delete next.deletedAt;
    Object.assign(look, next);
    delete look.deletedAt;
    await tx("readwrite", s => s.put(next), LOOKS).catch(() => undefined);
    return next;
  },
  /** Delete a look for the UI but keep a tombstone so sync can propagate the deletion. */
  async remove(id: string): Promise<void> {
    try {
      const look = await tx<SavedLook | undefined>("readonly", s => s.get(id), LOOKS);
      if (!look) return;
      const now = Date.now();
      await tx("readwrite", s => s.put({ ...look, deletedAt: now, updatedAt: now }), LOOKS);
    } catch { /* storage blocked: the row will be gone next time */ }
  },
};

// ---------------------------------------------------------------- rolls at the lab

/** Rolls shot with a lab time: stored on the device next to their frames, so the wait works offline. */
export const labRolls = {
  async list(): Promise<LabRoll[]> {
    try { return await tx<LabRoll[]>("readonly", s => s.getAll(), ROLLS); }
    catch { return []; }
  },
  put: (r: LabRoll) => tx("readwrite", s => s.put(r), ROLLS).catch(() => undefined),
  remove: (id: string) => tx("readwrite", s => s.delete(id), ROLLS).catch(() => undefined),
};
