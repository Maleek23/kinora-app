/**
 * Developing photos for templates. Full renders use the same engine as Export
 * (texture, crop, the photo's own readings); card previews use the look's colour
 * only on a small copy, so the list stays quick.
 */
import { useEffect, useState } from "react";
import { DEFAULT_PARAMS, LOOKS, PHOTO_KEYS, bakeHeadLut, bakeLut, cropRect, needsHeadLut, orientFor, pickLook, type LabParams } from "./pipeline";
import { effectiveParams } from "./batch";
import { ensureFilmTable } from "./colorworker";
import { exportPhoto, DEFAULT_PHOTO_CHOICE } from "./photoexport";
import { frameSeed, textureState } from "./texture";
import { encodeRecipe, canEncode } from "./recipecode";
import { effectPixels, showsEffects } from "./effectthumb";
import { composeTemplate, type Img, type Template } from "./templates";
import { crushLut, dimPixels, drawVideoFrame, encodePhotoVideo, makeClips, posterTime, type TemplateResult, type VideoPictures } from "./templatevideo";
import { applyLut, decodeImage } from "@/components/lut/lookPreview";
import type { GalleryItem } from "./gallery";

export interface TemplatePhoto { id: string; name: string; blob: Blob; params?: Partial<LabParams> }

export const lookName = (id: string) => LOOKS.find(l => l.id === id)?.name ?? id;
export const lookRecipeCode = (id: string) => { try { return canEncode({ look: id }) ? encodeRecipe({ look: id }) : null; } catch { return null; } };

/** The photo's own readings and framing, with the template's look on top. */
function paramsFor(photo: TemplatePhoto, lookId: string): LabParams {
  const own: Partial<LabParams> = {};
  for (const k of PHOTO_KEYS) if (photo.params && photo.params[k as keyof LabParams] !== undefined) (own as Record<string, unknown>)[k] = photo.params[k as keyof LabParams];
  if (!photo.params && /image\/(jpe?g|heic|heif)/.test(photo.blob.type)) own.unbake = 0.5; // phone files: ease the phone's processing
  // On-screen tape text belongs to a whole frame; a template crops photos into cells
  return { ...DEFAULT_PARAMS, ...own, ...pickLook(DEFAULT_PARAMS, lookId), look: lookId, tapeText: "none" } as LabParams;
}

async function toBitmap(blob: Blob): Promise<ImageBitmap> {
  return createImageBitmap(blob, { imageOrientation: "from-image" } as ImageBitmapOptions);
}

/** One photo developed in the look, full engine, long edge 2048. */
export async function developPhoto(photo: TemplatePhoto, lookId: string, onProgress?: (f: number) => void): Promise<ImageBitmap> {
  const params = paramsFor(photo, lookId);
  const item = { id: photo.id, name: photo.name, created: Date.now(), blob: photo.blob, params } as GalleryItem;
  const eff = await effectiveParams(item);
  await ensureFilmTable(eff);
  const res = await exportPhoto({
    src: photo.blob, p3: params.sourceGamut === "p3",
    lut: bakeLut(eff, null, 33), lutSize: 33, headLut: needsHeadLut(eff) ? bakeHeadLut(eff, null, 33) : null,
    state: { ...textureState(eff), seed: (frameSeed(photo.id) % 1000) + 1, orient: orientFor(eff) },
    cropFor: (w, h) => cropRect(eff, w, h),
    onProgress,
  }, { ...DEFAULT_PHOTO_CHOICE, format: "jpeg", depth: 8, quality: 0.92, size: "long2048" });
  return toBitmap(res.blob);
}

/** The photo as shot, long edge ≤ 2048 (before/after, recipe card). */
export async function originalPhoto(photo: TemplatePhoto): Promise<HTMLCanvasElement> {
  const img = await decodeImage(photo.blob, 2048);
  const c = document.createElement("canvas"); c.width = img.width; c.height = img.height;
  c.getContext("2d")!.putImageData(img, 0, 0);
  return c;
}

/** Make the template from the person's photos or clips: a JPEG, or an MP4/WebM. `say` gets a line for the button. */
export async function makeTemplate(t: Template, lookId: string, photos: TemplatePhoto[], caption: string | undefined, say: (line: string) => void, signal?: AbortSignal): Promise<TemplateResult> {
  const pct = (what: string) => (f: number) => say(`${what} ${Math.round(f * 100)}%`);
  if (t.clips) { say("Reading your clips…"); return makeClips(t, photos.map(p => p.blob), lookId, pct("Making the video"), signal); }
  const graded: ImageBitmap[] = [];
  for (let i = 0; i < photos.length; i++) {
    if (signal?.aborted) throw new DOMException("Cancelled", "AbortError");
    say(`Developing photo ${i + 1} of ${photos.length}…`);
    graded.push(await developPhoto(photos[i], lookId));
  }
  if (t.video) {
    const originals: Img[] = t.layout === "fromTo" ? await Promise.all(photos.map(originalPhoto)) : [];
    try { return await encodePhotoVideo(t, { graded, originals }, caption ?? "", pct("Making the video"), signal); }
    finally { graded.forEach(b => b.close()); }
  }
  say("Laying it out…");
  const needOriginals = t.layout === "beforeAfter" || t.layout === "recipe";
  const originals = needOriginals ? [await originalPhoto(photos[0])] : [];
  const canvas = await composeTemplate(t, graded, originals, { lookId, lookName: lookName(lookId), code: lookRecipeCode(lookId), caption });
  graded.forEach(b => b.close());
  return new Promise((res, rej) => canvas.toBlob(b => (b ? res({ blob: b, ext: "jpg" }) : rej(new Error("Couldn't save the image."))), "image/jpeg", 0.92));
}

// ---------------------------------------------------------------- card previews

const lutCache = new Map<string, { size: number; data: Float32Array; title: string }>();
async function previewLut(lookId: string) {
  const hit = lutCache.get(lookId);
  if (hit) return hit;
  const p = { ...DEFAULT_PARAMS, ...pickLook(DEFAULT_PARAMS, lookId), look: lookId } as LabParams;
  await ensureFilmTable(p);
  const lut = { size: 17, data: bakeLut(p, null, 17), title: lookId };
  lutCache.set(lookId, lut);
  return lut;
}
function imageDataCanvas(img: ImageData): HTMLCanvasElement {
  const c = document.createElement("canvas"); c.width = img.width; c.height = img.height;
  c.getContext("2d")!.putImageData(img, 0, 0);
  return c;
}

/** The middle of a picture at another shape. */
function coverPixels(img: ImageData, aspect: number): ImageData {
  const w = Math.round(Math.min(img.width, img.height * aspect)), h = Math.round(Math.min(img.height, img.width / aspect));
  return imageDataCanvas(img).getContext("2d")!.getImageData(Math.round((img.width - w) / 2), Math.round((img.height - h) / 2), w, h);
}

/** The template's samples in the look (colour, plus tape and flash) and untouched, small. */
export async function previewPictures(t: Template, lookId: string): Promise<VideoPictures> {
  const base = await previewLut(lookId);
  const p = { ...DEFAULT_PARAMS, ...pickLook(DEFAULT_PARAMS, lookId), look: lookId, frame: "none", dateStamp: false } as LabParams;
  const lut = t.layout === "lowLight" ? { ...base, data: crushLut(base.data) } : base;
  const imgs = await Promise.all(t.samples.slice(0, t.photos[1]).map(s => decodeImage(s, 720)));
  if (t.layout === "lowLight") imgs.forEach(i => dimPixels(i.data));
  const graded: HTMLCanvasElement[] = [];
  for (const i of imgs) {
    if (!showsEffects(p)) { graded.push(imageDataCanvas(applyLut(i, lut))); continue; }
    // Clips fill the frame, so their preview is cropped first and keeps the recorder's text
    const from = t.clips ? coverPixels(i, t.size.w / t.size.h) : i;
    graded.push(imageDataCanvas(new ImageData(await effectPixels(from, t.clips ? p : { ...p, tapeText: "none" }, null, undefined, lut.data), from.width, from.height)));
  }
  return { graded, originals: imgs.map(imageDataCanvas) };
}

/** A small still of the template on its sample photos (a video's most telling frame). */
export async function previewTemplate(t: Template, lookId: string, scale = 0.42): Promise<string> {
  const { graded, originals } = await previewPictures(t, lookId);
  if (t.video) {
    const c = document.createElement("canvas"); c.width = Math.round(1080 * scale); c.height = Math.round(1080 * scale * t.size.h / t.size.w);
    drawVideoFrame(t, c.getContext("2d")!, c.width, c.height, posterTime(t, graded.length), { graded, originals });
    return c.toDataURL("image/jpeg", 0.82);
  }
  const canvas = await composeTemplate(t, graded, originals, { lookId, lookName: lookName(lookId), code: lookRecipeCode(lookId), preview: true }, scale);
  return canvas.toDataURL("image/jpeg", 0.82);
}

const previewCache = new Map<string, Promise<string>>();
/** A template's card preview, made once per look and kept for the session. */
export function useTemplatePreview(t: Template | null, lookId?: string): string | null {
  const key = t ? `${t.id}|${lookId ?? t.look}` : "";
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!t) return;
    let alive = true;
    setUrl(null);
    if (!previewCache.has(key)) previewCache.set(key, previewTemplate(t, lookId ?? t.look).catch(e => { previewCache.delete(key); throw e; }));
    previewCache.get(key)!.then(u => alive && setUrl(u)).catch(() => {});
    return () => { alive = false; };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  return url;
}
