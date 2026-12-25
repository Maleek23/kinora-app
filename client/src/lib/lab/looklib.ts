/**
 * Everything the Looks page, Develop and Shoot share about looks beyond the
 * grade itself: which are hidden or favourited, the user's categories, image
 * thumbnails (a real photo through the look, never just a palette), and the
 * export helpers (.cube, HALD, camera-log, packs).
 *
 * Preferences live in localStorage on this device, scoped per account when
 * signed in and synced with the account's looks; thumbnails are cached in their
 * own IndexedDB database so the gallery's schema is untouched.
 */
import { effectPixels, showsEffects, withLookEffects } from "./effectthumb";
import { useEffect, useState } from "react";
import JSZip from "jszip";
import { DEFAULT_PARAMS, LOOKS, bakeLut, haldClut, sampleCustom, writeCube, type CustomLut, type LabParams } from "./pipeline";
import { lookPixelsAsync } from "./colorworker";
import { gallery, library, DEFAULT_CATEGORIES, type SavedLook } from "./gallery";
import { bakeLogLut, dwgCubeFileName, writeLogCube, shortName, type LogSpace, type ResolveProject } from "./logexport";
import { track } from "@/lib/analytics";
import { betaStep } from "@/lib/beta";

// ---------------------------------------------------------------- keys

/** One id space for built-in and saved looks. */
export const lookKey = {
  builtin: (id: string) => `k:${id}`,
  saved: (id: string) => `s:${id}`,
};

// ---------------------------------------------------------------- preferences

export interface LookPrefs { hidden: string[]; favs: string[]; categories: string[]; updatedAt?: number }
/** Signed-out preferences live where they always have; signed-in ones are per account. */
const LEGACY = "kinora.lookPrefs.v1";
const PREFIX = "kinora.lookPrefs.v2.";
const EVENT = "kinora:lookprefs";
/** A local preference change, so the sync engine knows there is something to push. */
export const PREFS_LOCAL_EVENT = "kinora:lookprefs-local-change";
const empty: LookPrefs = { hidden: [], favs: [], categories: [] };

let account: number | null = null;
const key = () => (account == null ? LEGACY : `${PREFIX}${account}`);

function clean(raw: unknown): LookPrefs {
  const p = (raw && typeof raw === "object" ? raw : {}) as Partial<LookPrefs>;
  const strings = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
  return {
    hidden: strings(p.hidden),
    favs: strings(p.favs),
    categories: strings(p.categories),
    ...(typeof p.updatedAt === "number" && Number.isFinite(p.updatedAt) ? { updatedAt: p.updatedAt } : {}),
  };
}

export function readPrefs(): LookPrefs {
  try {
    // A signed-in account starts from this device's anonymous preferences until
    // it has its own copy; the account's server copy then wins on first sync.
    const raw = localStorage.getItem(key()) ?? (account != null ? localStorage.getItem(LEGACY) : null);
    return clean(JSON.parse(raw || "{}"));
  } catch { return { ...empty }; }
}

function savePrefs(p: LookPrefs, stamp: boolean) {
  const next: LookPrefs = { ...p, ...(stamp ? { updatedAt: Date.now() } : {}) };
  try { localStorage.setItem(key(), JSON.stringify(next)); } catch { /* storage blocked: lasts this visit */ }
  memo = next;
  if (typeof window === "undefined") return;
  window.dispatchEvent(new Event(EVENT));
  if (stamp) window.dispatchEvent(new Event(PREFS_LOCAL_EVENT));
}
function writePrefs(p: LookPrefs) { savePrefs(p, true); }
let memo: LookPrefs | null = null;
const current = () => (memo ??= readPrefs());

const toggle = (list: string[], key: string, on?: boolean) => {
  const has = list.includes(key), want = on ?? !has;
  return want ? (has ? list : [...list, key]) : list.filter(k => k !== key);
};

export const prefs = {
  get: current,
  snapshot: current,
  /** Switch to an account's preferences (or back to this device's anonymous ones). */
  setAccount: (id: number | null) => {
    if (account === id) return;
    account = id;
    memo = null;
    if (typeof window !== "undefined") window.dispatchEvent(new Event(EVENT));
  },
  /** Apply the account's copy without marking it as a local change. */
  applyRemote: (p: LookPrefs) => savePrefs(clean(p), false),
  setHidden: (keys: string[], on: boolean) => { const p = current(); writePrefs({ ...p, hidden: keys.reduce((l, k) => toggle(l, k, on), p.hidden) }); },
  toggleFav: (key: string) => { const p = current(); writePrefs({ ...p, favs: toggle(p.favs, key) }); },
  addCategory: (name: string) => { const p = current(); const n = name.trim(); if (n && !p.categories.includes(n)) writePrefs({ ...p, categories: [...p.categories, n] }); },
  removeCategory: (name: string) => { const p = current(); writePrefs({ ...p, categories: p.categories.filter(c => c !== name) }); },
  renameCategory: (from: string, to: string) => { const p = current(); writePrefs({ ...p, categories: p.categories.map(c => (c === from ? to.trim() : c)) }); },
};

/** Live preferences: re-renders when any page changes them (or another tab does). */
export function useLookPrefs(): LookPrefs {
  const [p, setP] = useState(current);
  useEffect(() => {
    const on = () => { memo = null; setP(current()); };
    window.addEventListener(EVENT, on); window.addEventListener("storage", on);
    return () => { window.removeEventListener(EVENT, on); window.removeEventListener("storage", on); };
  }, []);
  return p;
}

/** Hide hidden looks and put favourites first, keeping the original order otherwise. */
export function arrange<T>(items: T[], keyOf: (t: T) => string, p: LookPrefs): T[] {
  const hidden = new Set(p.hidden), favs = new Set(p.favs);
  const shown = items.filter(i => !hidden.has(keyOf(i)));
  return [...shown.filter(i => favs.has(keyOf(i))), ...shown.filter(i => !favs.has(keyOf(i)))];
}

/** Every category a saved look can go in: defaults, the user's own, and any already in use. */
export function allCategories(saved: SavedLook[], p: LookPrefs): string[] {
  return [...new Set([...DEFAULT_CATEGORIES, ...p.categories, ...saved.map(l => l.category)])];
}

// ---------------------------------------------------------------- thumbnails

type Pixels = { data: Uint8ClampedArray; width: number; height: number };
const THUMB_EDGE = 360;

/** Draw any image source to pixels with its long edge at `edge`. */
export async function toPixels(src: Blob | string, edge = THUMB_EDGE): Promise<Pixels> {
  const blob = typeof src === "string" ? await (await fetch(src)).blob() : src;
  const bmp = await createImageBitmap(blob, { imageOrientation: "from-image" } as ImageBitmapOptions);
  const k = Math.min(1, edge / Math.max(bmp.width, bmp.height));
  const w = Math.max(1, Math.round(bmp.width * k)), h = Math.max(1, Math.round(bmp.height * k));
  const c = document.createElement("canvas"); c.width = w; c.height = h;
  const ctx = c.getContext("2d", { willReadFrequently: true })!;
  ctx.drawImage(bmp, 0, 0, w, h); bmp.close?.();
  const d = ctx.getImageData(0, 0, w, h);
  return { data: d.data, width: w, height: h };
}

/** A photo through a look's colour (no texture), as a small JPEG data URL. */
export function renderThumb(src: Pixels, params: LabParams, custom: CustomLut | null): string {
  const lut: CustomLut = { size: 17, data: bakeLut({ ...params, grain: 0, halation: 0 }, custom, 17), title: "thumb" };
  const c = document.createElement("canvas"); c.width = src.width; c.height = src.height;
  const ctx = c.getContext("2d")!, out = ctx.createImageData(src.width, src.height), d = src.data;
  const memoPx = new Map<number, number[]>();
  for (let i = 0; i < d.length; i += 4) {
    const key = (d[i] << 16) | (d[i + 1] << 8) | d[i + 2];
    let v = memoPx.get(key);
    if (!v) { v = sampleCustom(lut, [d[i] / 255, d[i + 1] / 255, d[i + 2] / 255]); memoPx.set(key, v); }
    out.data[i] = v[0] * 255 + 0.5; out.data[i + 1] = v[1] * 255 + 0.5; out.data[i + 2] = v[2] * 255 + 0.5; out.data[i + 3] = 255;
  }
  ctx.putImageData(out, 0, 0);
  return c.toDataURL("image/jpeg", 0.82);
}

/** renderThumb, with the colour work done in the colour worker (for loops over many looks). */
export async function renderThumbAsync(src: Pixels, params: LabParams, custom: CustomLut | null, signal?: AbortSignal): Promise<string> {
  const full = withLookEffects(params);
  const px = showsEffects(full) ? await effectPixels(src, full, custom, signal) : await lookPixelsAsync(src, { ...params, grain: 0, halation: 0 }, custom, 17, signal);
  const c = document.createElement("canvas"); c.width = src.width; c.height = src.height;
  c.getContext("2d")!.putImageData(new ImageData(new Uint8ClampedArray(px.buffer as ArrayBuffer), src.width, src.height), 0, 0);
  return c.toDataURL("image/jpeg", 0.82);
}

/** Shrink an image (data URL, blob URL or Blob) to a small JPEG data URL for storage. */
export async function shrink(src: Blob | string, edge = THUMB_EDGE): Promise<string> {
  const p = await toPixels(src, edge);
  const c = document.createElement("canvas"); c.width = p.width; c.height = p.height;
  c.getContext("2d")!.putImageData(new ImageData(p.data, p.width, p.height), 0, 0);
  return c.toDataURL("image/jpeg", 0.82);
}

const SAMPLE = "media/reference/before.png";

/**
 * The photo every look is shown on: your latest photo in Develop (with its own
 * base settings, so RAW and phone photos read right), else Kinora's sample.
 */
const PREVIEW_PICK = "kinora.looks.previewPhoto";
/** Which photo the Looks page shows looks on: a gallery id, "sample", or unset (latest photo). */
export const previewPick = {
  get: (): string | null => { try { return localStorage.getItem(PREVIEW_PICK); } catch { return null; } },
  set: (id: string | null) => { try { if (id) localStorage.setItem(PREVIEW_PICK, id); else localStorage.removeItem(PREVIEW_PICK); } catch { /* per visit */ } sourcePromise = null; },
};

export async function previewSource(): Promise<{ key: string; pixels: Pixels; base: Partial<LabParams> }> {
  const pick = previewPick.get();
  if (pick === "sample") return { key: "sample", pixels: await toPixels(SAMPLE), base: { unbake: 0 } };
  try {
    const images = (await gallery.list()).filter(i => i.blob.type.startsWith("image/"));
    const latest = images.find(i => i.id === pick) ?? images[0];
    if (latest) {
      const pixels = await toPixels(latest.blob);
      const { unbake, sourceGain, exposure, sourceGamut } = latest.params;
      return { key: `photo:${latest.id}`, pixels, base: { unbake, sourceGain, exposure, ...(sourceGamut ? { sourceGamut } : {}) } };
    }
  } catch { /* fall back to the sample */ }
  return { key: "sample", pixels: await toPixels(SAMPLE), base: { unbake: 0 } };
}

// Thumbnail cache: its own small database, keyed by look + preview photo
function thumbDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open("kinora-thumbs", 1);
    req.onupgradeneeded = () => { if (!req.result.objectStoreNames.contains("thumbs")) req.result.createObjectStore("thumbs"); };
    req.onsuccess = () => resolve(req.result); req.onerror = () => reject(req.error);
  });
}
export const thumbCache = {
  async get(key: string): Promise<string | undefined> {
    try { const db = await thumbDb(); return await new Promise(res => { const r = db.transaction("thumbs").objectStore("thumbs").get(key); r.onsuccess = () => res(r.result); r.onerror = () => res(undefined); }); }
    catch { return undefined; }
  },
  async put(key: string, url: string) {
    try { const db = await thumbDb(); db.transaction("thumbs", "readwrite").objectStore("thumbs").put(url, key); } catch { /* cache is optional */ }
  },
};

/** Params that show a built-in look on a photo with that photo's base settings. */
export const builtinParams = (id: string, base: Partial<LabParams>): LabParams => ({ ...DEFAULT_PARAMS, ...base, look: id });
/** Params that show a saved look on a photo (the look's grade, the photo's source settings). */
export const savedParams = (l: SavedLook, base: Partial<LabParams>): LabParams => ({ ...DEFAULT_PARAMS, ...l.params, ...base });

// ---------------------------------------------------------------- exports

type HostSave = (data: Blob, filename: string) => unknown;
/** Save a file; embedded hosts (the artifact) supply their own save. */
export function download(data: Blob, filename: string) {
  track("first_export", { once: true });
  if (/\.(cube|3dl|dctl|look|xmp|zip)$/i.test(filename)) betaStep("export_lut");
  const host = (window as unknown as { chromaLabSave?: HostSave }).chromaLabSave;
  if (host) return host(data, filename);
  const url = URL.createObjectURL(data), a = document.createElement("a");
  a.href = url; a.download = filename; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export const slug = (s: string) => s.trim().replace(/[^\w-]+/g, "_").replace(/^_+|_+$/g, "") || "kinora_look";

export interface ExportableLook { name: string; params: LabParams; custom?: CustomLut | null }

/** A look as .cube for Rec.709 / sRGB footage (colour only). */
export function cubeFor(l: ExportableLook, size: 33 | 65): Blob {
  return new Blob([writeCube(bakeLut(l.params, l.custom ?? null, size), size, l.name)], { type: "text/plain" });
}

/** A look as a HALD CLUT image. */
export async function haldFor(l: ExportableLook): Promise<Blob> {
  const img = haldClut(l.params, l.custom ?? null);
  const c = document.createElement("canvas"); c.width = img.width; c.height = img.height;
  c.getContext("2d")!.putImageData(img, 0, 0);
  const png = await new Promise<Blob | null>(res => c.toBlob(res, "image/png"));
  if (!png) throw new Error("The HALD image couldn't be encoded.");
  return png;
}

/**
 * A look as a camera-log LUT for DaVinci Resolve: log in, Rec.709 Gamma 2.4 out
 * (Simple project, DaVinci YRGB), or DaVinci WG/Intermediate out (Color Managed).
 */
export async function logCubeFor(l: ExportableLook, space: LogSpace, size: 33 | 65, onProgress?: (f: number) => void, project: ResolveProject = "yrgb"): Promise<{ blob: Blob; filename: string }> {
  if (project === "managed") {
    const lut = await bakeLogLut(l.params, l.custom ?? null, space, size, onProgress, "dwg");
    return { blob: new Blob([writeLogCube(lut, size, l.name, space, "dwg")], { type: "text/plain" }), filename: dwgCubeFileName(slug(l.name), space, size, slug) };
  }
  const lut = await bakeLogLut(l.params, l.custom ?? null, space, size, onProgress);
  return { blob: new Blob([writeLogCube(lut, size, l.name, space)], { type: "text/plain" }), filename: `${slug(l.name)}_${slug(shortName(space))}_${size}.cube` };
}

/** A ZIP of .cube files, one per look. */
export async function lutPack(looks: ExportableLook[], packName: string): Promise<Blob> {
  const zip = new JSZip(), used = new Set<string>();
  for (const l of looks) {
    let file = slug(l.name); while (used.has(file)) file += "_"; used.add(file);
    zip.file(`${slug(packName)}/${file}.cube`, writeCube(bakeLut(l.params, l.custom ?? null, 33), 33, l.name));
  }
  return zip.generateAsync({ type: "blob" });
}

/** Built-in looks as exportable entries. */
export const builtinExportable = (id: string): ExportableLook => ({ name: LOOKS.find(l => l.id === id)?.name ?? id, params: { ...DEFAULT_PARAMS, look: id } });

/** Copy a saved look (or turn a built-in look into an editable saved one). */
export async function duplicateLook(from: { name: string; params: LabParams; custom?: CustomLut | null; category?: string; thumb?: string; refThumbs?: string[] }): Promise<SavedLook> {
  const look: SavedLook = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, name: `${from.name} copy`, category: from.category ?? "Film",
    created: Date.now(), params: from.params, custom: from.custom ?? null, thumb: from.thumb, refThumbs: from.refThumbs,
  };
  await library.put(look);
  return look;
}

// ---------------------------------------------------------------- thumbnail hook

export interface ThumbEntry { key: string; params: LabParams; custom?: CustomLut | null; stored?: string }
let sourcePromise: Promise<Awaited<ReturnType<typeof previewSource>>> | null = null;
/** The preview photo, decoded once per visit (call `refreshPreviewSource` after importing photos). */
export const sharedPreviewSource = () => (sourcePromise ??= previewSource());
export const refreshPreviewSource = () => { sourcePromise = null; };

/**
 * Image thumbnails for a list of looks: a stored picture when the look has one,
 * else the preview photo rendered through the look (cached across visits),
 * rendered one at a time when the browser is idle.
 */
export function useLookImageThumbs(entries: ThumbEntry[], enabled = true, sourceToken = ""): Record<string, string> {
  const [thumbs, setThumbs] = useState<Record<string, string>>({});
  const sig = entries.map(e => e.key + (e.stored ? "*" : "")).join("|");
  // A different preview photo: drop rendered thumbnails (stored pictures stay)
  useEffect(() => { setThumbs({}); }, [sourceToken]);
  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    const ctl = new AbortController();
    const stored = Object.fromEntries(entries.filter(e => e.stored).map(e => [e.key, e.stored!]));
    setThumbs(t => ({ ...t, ...stored }));
    (async () => {
      const src = await sharedPreviewSource();
      type IdleWin = Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number };
      const w = window as IdleWin;
      const idle = () => new Promise<void>(res => (w.requestIdleCallback ? w.requestIdleCallback(() => res(), { timeout: 150 }) : setTimeout(res, 16)));
      // Thumbnails reach React in batches, not one re-render per look (the camera
      // and the looks page hold 150+ of them)
      let pending: Record<string, string> = {}, flushedAt = performance.now();
      const flush = () => {
        flushedAt = performance.now();
        if (!alive || !Object.keys(pending).length) return;
        const add = pending; pending = {};
        setThumbs(t => ({ ...t, ...add }));
      };
      for (const e of entries) {
        if (!alive) return;
        if (performance.now() - flushedAt > 200) flush();
        if (e.stored) continue;
        const cacheKey = `${e.key}|${src.key}${showsEffects(withLookEffects(e.params)) ? "|fx4" : ""}`;
        let url = await thumbCache.get(cacheKey);
        if (!url) {
          await idle();
          if (!alive) return;
          try { url = await renderThumbAsync(src.pixels, { ...e.params, ...src.base }, e.custom ?? null, ctl.signal); thumbCache.put(cacheKey, url); }
          catch { if (!alive) return; continue; }
        }
        pending[e.key] = url;
      }
      flush();
    })();
    return () => { alive = false; ctl.abort(); };
  }, [sig, enabled, sourceToken]); // eslint-disable-line react-hooks/exhaustive-deps
  return thumbs;
}
