/**
 * Presets and batch edits: copy one photo's edit and paste it onto others,
 * put a look on many photos at once, and export a selection as finished
 * photos. Every photo keeps its own framing (crop, straighten), white-balance
 * reading and date: only the look and grade travel.
 */
import { DEFAULT_PARAMS, LOOKS, bakeLut, bakeHeadLut, cropRect, needsHeadLut, orientFor, pickLook, type CustomLut, type LabParams } from "./pipeline";
import { PHOTO_KEYS, encodeRecipe, recipePatch } from "./recipecode";
import { slug } from "./looklib";
import { gallery, type GalleryItem, type SavedLook } from "./gallery";
import { estimateSceneKelvin } from "./filmbalance";
import { SkinMeter, skinSettings, sourceLut } from "./skin";
import { frameSeed, textureState } from "./texture";
import { FORMAT_INFO, exportPhoto, fileSuffix, loadPhotoChoice, type PhotoChoice } from "./photoexport";
import { TIER_CONFIG, normalizeTier } from "@shared/tiers";

const KEY = "kinora.copiedEdit.v1";

export interface CopiedEdit {
  /** Everything but the photo's own settings (framing, source gain, white-balance reading, date). */
  params: LabParams;
  custom: CustomLut | null;
  /** What it was copied from, for the "Paste edit from …" label. */
  from: string;
  at: number;
}

/** Strip the photo-only keys: what's left is the edit that can travel. */
export function editOnly(p: LabParams): LabParams {
  const out = { ...p } as Record<string, unknown>;
  for (const k of PHOTO_KEYS) delete out[k];
  return out as unknown as LabParams;
}

export function copyEdit(params: LabParams, custom: CustomLut | null, from: string): CopiedEdit {
  const c: CopiedEdit = { params: editOnly(params), custom, from, at: Date.now() };
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...c, custom: custom ? { ...custom, data: Array.from(custom.data) } : null }));
  } catch { /* storage full or blocked: the copy lasts for this page only */ }
  mem = c;
  window.dispatchEvent(new Event("kinora:copied-edit"));
  return c;
}

let mem: CopiedEdit | null = null;

export function readCopiedEdit(): CopiedEdit | null {
  if (mem) return mem;
  try {
    const raw = localStorage.getItem(KEY); if (!raw) return null;
    const j = JSON.parse(raw);
    mem = { ...j, custom: j.custom ? { ...j.custom, data: new Float32Array(j.custom.data) } : null };
    return mem;
  } catch { return null; }
}

/** The patch that pastes a copied edit onto a photo: the edit replaces the photo's, its own settings stay. */
export function pastePatch(current: LabParams, c: CopiedEdit): Partial<LabParams> {
  return recipePatch(current, { ...DEFAULT_PARAMS, ...c.params } as LabParams);
}

export type LookChoice = { kind: "builtin"; id: string } | { kind: "saved"; look: SavedLook };

export function lookChoiceName(c: LookChoice): string {
  return c.kind === "saved" ? c.look.name : (LOOKS.find(l => l.id === c.id)?.name ?? c.id);
}

/** A photo's params and custom LUT after putting a look on it (same rules as Develop). */
export function withLook(item: Pick<GalleryItem, "params" | "custom">, c: LookChoice): { params: LabParams; custom: CustomLut | null } {
  if (c.kind === "builtin") return { params: { ...item.params, ...pickLook(item.params, c.id) } as LabParams, custom: null };
  const grade = editOnly(c.look.params) as Partial<LabParams>;
  delete (grade as Record<string, unknown>).sourceGain;
  return { params: { ...item.params, ...grade } as LabParams, custom: c.look.custom ?? null };
}

/** Write new edits for many photos. Returns how many were saved. */
export async function saveMany(items: GalleryItem[], next: (it: GalleryItem) => { params: LabParams; custom: CustomLut | null }): Promise<number> {
  let n = 0;
  for (const it of items) {
    const r = next(it);
    await gallery.saveEdits(it.id, r.params, r.custom);
    n++;
  }
  return n;
}

// ---------------------------------------------------------------- batch export

/** A small sRGB copy of a photo (for the white-balance reading and skin measure Develop also makes). */
async function smallPixels(blob: Blob, edge: number) {
  const bmp = await createImageBitmap(blob);
  const s = Math.min(1, edge / Math.max(bmp.width, bmp.height));
  const c = document.createElement("canvas"); c.width = Math.max(1, Math.round(bmp.width * s)); c.height = Math.max(1, Math.round(bmp.height * s));
  const ctx = c.getContext("2d", { willReadFrequently: true })!;
  ctx.drawImage(bmp, 0, 0, c.width, c.height); bmp.close?.();
  return { data: ctx.getImageData(0, 0, c.width, c.height).data, width: c.width, height: c.height };
}

/** The params Develop renders a photo with: its edit plus this shot's white-balance reading, skin measure and frame seed. */
export async function effectiveParams(it: GalleryItem): Promise<LabParams> {
  const p = { ...DEFAULT_PARAMS, ...it.params } as LabParams;
  let sceneKelvin = p.sceneKelvin;
  const needK = !sceneKelvin, needSkin = (p.skinAuto ?? 0) > 0;
  const px = needK || needSkin ? await smallPixels(it.blob, 160).catch(() => null) : null;
  if (px && needK) {
    const lin = new Float32Array((px.data.length / 4) * 3);
    for (let i = 0, j = 0; i < px.data.length; i += 4, j += 3) for (let k = 0; k < 3; k++) { const c = px.data[i + k] / 255; lin[j + k] = c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); }
    sceneKelvin = estimateSceneKelvin(lin);
  }
  const eff: LabParams = { ...p, sceneKelvin, skinAutoHue: 0, leakSeed: (p.leakSeed ?? 0) + frameSeed(it.id) };
  if (px && needSkin) {
    const meter = new SkinMeter(), ss = skinSettings(p);
    meter.add(px.data, px.width, px.height, { data: bakeLut(eff, it.custom ?? null, 33), size: 33 }, sourceLut(p), ss);
    eff.skinAutoHue = meter.result(ss).offset ?? 0;
  }
  return eff;
}

export interface BatchExportProgress { index: number; total: number; name: string; fraction: number }

/** The display name of the look a photo's edit uses — the same rule Develop's export name follows. */
export function exportLookName(params: Pick<LabParams, "look">, custom: CustomLut | null): string {
  return LOOKS.find(l => l.id === params.look)?.name ?? custom?.title ?? "Custom";
}

/** A batch output's file name: the photo's own name, then the look it was graded with, so a pile of exports stays tellable apart. */
export function batchPhotoFileName(originalName: string, lookName: string, suffix: string, ext: string): string {
  const base = (originalName.replace(/\.[^.]+$/, "") || "kinora").replace(/[^\w-]+/g, "_").slice(0, 60);
  return `${base}_${slug(lookName).slice(0, 40)}_kinora${suffix}.${ext}`;
}

/** Reserve a name within one batch: repeats (the same photo and look twice, or colliding originals) get _2, _3, … */
export function uniqueBatchFileName(name: string, used: Set<string>): string {
  if (!used.has(name)) { used.add(name); return name; }
  const dot = name.lastIndexOf(".");
  const stem = dot > 0 ? name.slice(0, dot) : name, ext = dot > 0 ? name.slice(dot) : "";
  let n = 2, candidate = `${stem}_${n}${ext}`;
  while (used.has(candidate)) { n++; candidate = `${stem}_${n}${ext}`; }
  used.add(candidate);
  return candidate;
}

export interface BatchManifestEntry { file: string; original: string; look: string; recipe: string | null }

export interface BatchExportResult { files: File[]; skipped: string[]; manifest: File | null }

/** The manifest text for a multi-photo batch: one line per file, naming the look (and recipe code, when the edit has one) behind it. */
export function batchManifest(entries: BatchManifestEntry[], date: Date): string {
  const lines = entries.map(e => `${e.file} — from ${e.original} — look: ${e.look}${e.recipe ? ` — recipe: ${e.recipe}` : ""}`);
  return [`Kinora batch export — ${date.toISOString().slice(0, 10)}`, `${entries.length} photo${entries.length === 1 ? "" : "s"}`, "", ...lines, ""].join("\n");
}

/** The manifest as its own file, kept apart from the photos: a text file inside an iOS photo share can cost the batch its "Save N Images" action. */
export function batchManifestFile(entries: BatchManifestEntry[], date: Date): File | null {
  return entries.length > 1 ? new File([batchManifest(entries, date)], "kinora_batch_manifest.txt", { type: "text/plain" }) : null;
}

/** Assemble an export result: photos in `files`, the manifest (multi-photo batches only) on its own field, never among them. */
export function batchExportResult(files: File[], skipped: string[], entries: BatchManifestEntry[], date: Date): BatchExportResult {
  return { files, skipped, manifest: batchManifestFile(entries, date) };
}

/**
 * Render each photo full size with its own edit, crop and texture (the same
 * engine and tiles as a single export), in the saved size and format.
 * Videos are skipped. Returns the photos in `files` and the batch manifest
 * separately in `manifest`; callers share/download only the photos and
 * deliver the manifest on its own (download path or a "Save list" action).
 */
export async function exportMany(items: GalleryItem[], onProgress: (p: BatchExportProgress) => void, choice: PhotoChoice = loadPhotoChoice(), signal?: AbortSignal): Promise<BatchExportResult> {
  const photos = items.filter(i => i.blob.type.startsWith("image/"));
  const files: File[] = [], skipped: string[] = items.filter(i => !i.blob.type.startsWith("image/")).map(i => i.name);
  const manifest: BatchManifestEntry[] = [];
  const usedNames = new Set<string>();
  const info = FORMAT_INFO[choice.format];
  for (let i = 0; i < photos.length; i++) {
    if (signal?.aborted) break;
    const it = photos[i];
    onProgress({ index: i, total: photos.length, name: it.name, fraction: 0 });
    try {
      const eff = await effectiveParams(it);
      const custom = it.custom ?? null;
      const seed = (frameSeed(it.id) % 1000) + 1;
      const res = await exportPhoto({
        src: it.blob, p3: it.params.sourceGamut === "p3",
        lut: bakeLut(eff, custom, 33), lutSize: 33, headLut: needsHeadLut(eff) ? bakeHeadLut(eff, custom, 33) : null,
        state: { ...textureState(eff), seed, orient: orientFor(eff) },
        cropFor: (w, h) => cropRect(eff, w, h),
        onProgress: f => onProgress({ index: i, total: photos.length, name: it.name, fraction: f }),
      }, choice);
      const lookName = exportLookName(eff, custom);
      const fileName = uniqueBatchFileName(batchPhotoFileName(it.name, lookName, fileSuffix(choice), res.ext), usedNames);
      files.push(new File([res.blob], fileName, { type: info.mime }));
      let recipe: string | null = null;
      try { recipe = LOOKS.some(l => l.id === eff.look) ? encodeRecipe(eff) : null; } catch { recipe = null; }
      manifest.push({ file: fileName, original: it.name, look: lookName, recipe });
    } catch {
      skipped.push(it.name);
    }
  }
  return batchExportResult(files, skipped, manifest, new Date());
}

/**
 * Exporting several photos is open to every plan; each photo keeps the plan's
 * own limits, exactly as if it were exported on its own from Develop:
 * (Today every plan exports full resolution and 16-bit, so nothing is held back.)
 */
export function choiceForTier(c: PhotoChoice, tier: string | null | undefined): PhotoChoice {
  const t = TIER_CONFIG[normalizeTier(tier)];
  let out = c;
  if (t.maxExportLongEdge > 0 && !(c.size === "long2048" || c.size === "long1080")) out = { ...out, size: t.maxExportLongEdge >= 2048 ? "long2048" : "long1080" };
  if (!t.deepExport && out.depth === 16) out = { ...out, depth: 8 };
  return out;
}

/** True when a share rejection means the person closed the share sheet (not a failure worth falling back from). */
export const isShareAbort = (e: unknown): boolean => (e as { name?: unknown } | null)?.name === "AbortError";

/** Download files one by one (the browser path, and the manifest's own "Save list" path). */
export async function downloadFiles(files: File[]): Promise<void> {
  for (const f of files) {
    const url = URL.createObjectURL(f), a = document.createElement("a");
    a.href = url; a.download = f.name; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    await new Promise(r => setTimeout(r, 350)); // browsers drop rapid back-to-back downloads
  }
}

/**
 * Share the files (iOS share sheet saves them to Photos), or download them one by one.
 * Closing the share sheet is its own outcome — "cancelled" — and downloads nothing.
 */
export async function deliverFiles(files: File[], title: string): Promise<"shared" | "downloaded" | "cancelled" | "none"> {
  if (!files.length) return "none";
  if (navigator.canShare?.({ files })) {
    try { await navigator.share({ files, title }); return "shared"; }
    catch (e) { if (isShareAbort(e)) return "cancelled"; /* blocked: download instead */ }
  }
  await downloadFiles(files);
  return "downloaded";
}
