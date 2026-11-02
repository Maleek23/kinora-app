/**
 * On-device gallery for Chroma Lab. Originals are stored untouched in
 * IndexedDB next to their edit settings, so every edit stays non-destructive
 * and nothing leaves the device.
 */

import type { LabParams } from "./pipeline";

export interface GalleryItem {
  id: string;
  name: string;
  created: number;
  blob: Blob;
  params: LabParams;
}

const DB = "chroma-lab", STORE = "photos";

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: "id" });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  return new Promise((resolve, reject) => {
    const req = fn(db.transaction(STORE, mode).objectStore(STORE));
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export const gallery = {
  async list(): Promise<GalleryItem[]> {
    try {
      const items = await tx<GalleryItem[]>("readonly", s => s.getAll());
      return items.sort((a, b) => b.created - a.created);
    } catch {
      return []; // private browsing or storage blocked: the Lab still works for this visit
    }
  },
  put: (item: GalleryItem) => tx("readwrite", s => s.put(item)).catch(() => undefined),
  remove: (id: string) => tx("readwrite", s => s.delete(id)).catch(() => undefined),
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
