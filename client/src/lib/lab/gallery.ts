/**
 * On-device gallery for Kinora Lab. Originals are stored untouched in
 * IndexedDB next to their edit settings, so every edit stays non-destructive
 * and nothing leaves the device.
 */

import type { CustomLut, LabParams } from "./pipeline";
import type { SourceInfo } from "./meta";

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

const DB = "chroma-lab", STORE = "photos", EDITS = "edits", LOOKS = "looks";

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 3);
    req.onupgradeneeded = () => {
      // Media and edits live in separate stores, so saving a slider change never rewrites the photo or video
      if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE, { keyPath: "id" });
      if (!req.result.objectStoreNames.contains(EDITS)) req.result.createObjectStore(EDITS, { keyPath: "id" });
      if (!req.result.objectStoreNames.contains(LOOKS)) req.result.createObjectStore(LOOKS, { keyPath: "id" });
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
  async list(): Promise<GalleryItem[]> {
    try {
      const [items, edits] = await Promise.all([
        tx<GalleryItem[]>("readonly", s => s.getAll()),
        tx<{ id: string; params: LabParams; custom?: CustomLut | null }[]>("readonly", s => s.getAll(), EDITS),
      ]);
      const byId = new Map(edits.map(e => [e.id, e]));
      return items.map(i => ({ ...i, ...(byId.get(i.id) ?? {}) })).sort((a, b) => b.created - a.created);
    } catch {
      return []; // private browsing or storage blocked: the Lab still works for this visit
    }
  },
  /** Store a new photo or video (with its starting settings). */
  put: (item: GalleryItem) => tx("readwrite", s => s.put(item)).catch(() => undefined),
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

export const library = {
  async list(): Promise<SavedLook[]> {
    try { return (await tx<SavedLook[]>("readonly", s => s.getAll(), LOOKS)).sort((a, b) => b.created - a.created); }
    catch { return []; }
  },
  put: (look: SavedLook) => tx("readwrite", s => s.put(look), LOOKS).catch(() => undefined),
  remove: (id: string) => tx("readwrite", s => s.delete(id), LOOKS).catch(() => undefined),
};
