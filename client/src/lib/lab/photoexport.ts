/**
 * Finished-photo export: format, bit depth, size and colour tag, on top of the
 * tiled full-size render (hires.ts).
 *
 *   JPEG  8-bit, quality 50-100. canvas.toBlob where one canvas can hold the
 *         picture; above that (iOS Safari caps a canvas at 16.7 MP), a
 *         streaming encoder that never needs the whole picture in memory.
 *   PNG   8-bit or 16-bit, lossless; written strip by strip.
 *   TIFF  16-bit (or 8), uncompressed or deflate; written strip by strip.
 *   WebP / AVIF / HEIC  canvas.toBlob, only where this browser can encode
 *         them (detected), and only up to the size one canvas can hold.
 *
 * Kinora renders in sRGB (Display P3 sources are brought into the film's
 * Rec.709/sRGB working space before the look), so files are tagged sRGB:
 * an ICC profile in JPEG and TIFF, an sRGB chunk in PNG.
 */

import { renderHires, planSize, type HiresOptions, type HiresPlan, type SizeChoice } from "./hires";
import { PngWriter, TiffWriter, canDeflate, tagJpeg, type ColorTag, type Strip } from "./imgenc";
import { JpegStreamEncoder } from "./jpegenc";

export type PhotoFormat = "jpeg" | "png" | "tiff" | "webp" | "avif" | "heic";
export type SizeId = "original" | "x1.5" | "x2" | "long4096" | "long3000" | "long2048" | "long1080";

export interface PhotoChoice {
  format: PhotoFormat;
  /** Lossy formats: 0.5 .. 1. */
  quality: number;
  /** PNG and TIFF. */
  depth: 8 | 16;
  /** TIFF: deflate (lossless, smaller) or uncompressed (opens anywhere). */
  tiffDeflate: boolean;
  size: SizeId;
}

export const DEFAULT_PHOTO_CHOICE: PhotoChoice = { format: "jpeg", quality: 0.92, depth: 16, tiffDeflate: true, size: "original" };

export const SIZE_CHOICES: { id: SizeId; label: string; choice: SizeChoice }[] = [
  { id: "original", label: "Original", choice: { kind: "original" } },
  { id: "x1.5", label: "×1.5 film upscale", choice: { kind: "upscale", factor: 1.5 } },
  { id: "x2", label: "×2 film upscale", choice: { kind: "upscale", factor: 2 } },
  { id: "long4096", label: "4096 px long edge", choice: { kind: "long", edge: 4096 } },
  { id: "long3000", label: "3000 px long edge", choice: { kind: "long", edge: 3000 } },
  { id: "long2048", label: "2048 px long edge", choice: { kind: "long", edge: 2048 } },
  { id: "long1080", label: "1080 px long edge", choice: { kind: "long", edge: 1080 } },
];

export const FORMAT_INFO: Record<PhotoFormat, { label: string; ext: string; mime: string; lossy: boolean; deep: boolean }> = {
  jpeg: { label: "JPEG", ext: "jpg", mime: "image/jpeg", lossy: true, deep: false },
  png: { label: "PNG", ext: "png", mime: "image/png", lossy: false, deep: true },
  tiff: { label: "TIFF", ext: "tif", mime: "image/tiff", lossy: false, deep: true },
  webp: { label: "WebP", ext: "webp", mime: "image/webp", lossy: true, deep: false },
  avif: { label: "AVIF", ext: "avif", mime: "image/avif", lossy: true, deep: false },
  heic: { label: "HEIC", ext: "heic", mime: "image/heic", lossy: true, deep: false },
};

export interface PhotoCaps {
  /** Formats this browser can write. */
  formats: PhotoFormat[];
  /** 16-bit PNG/TIFF: the GPU can render 32-bit float and the browser can deflate. */
  deep: boolean;
  /** Largest picture one canvas can hold here (pixels). */
  canvasArea: number;
  /** Largest GPU texture. */
  maxTexture: number;
}

export const isIOS = () => typeof navigator !== "undefined" && (/iP(hone|ad|od)/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1));
const isSafari = () => typeof navigator !== "undefined" && /Safari\//.test(navigator.userAgent) && !/Chrom(e|ium)|Edg\//.test(navigator.userAgent);

/** iOS Safari won't make a canvas over 16.7 MP; desktop browsers allow far more, but each pixel costs 4 bytes. */
export function canvasAreaLimit(): number { return isIOS() || isSafari() ? 16_777_216 : 120_000_000; }
/** Above this, JPEG streams through the JS encoder instead of one big canvas (memory, and iOS). */
const nativeJpegArea = () => Math.min(canvasAreaLimit(), 36_000_000);

let capsP: Promise<PhotoCaps> | null = null;
export function photoCaps(): Promise<PhotoCaps> {
  return capsP ??= (async () => {
    const formats: PhotoFormat[] = ["jpeg", "png", "tiff"];
    const c = document.createElement("canvas"); c.width = c.height = 8;
    c.getContext("2d")!.fillRect(0, 0, 4, 4);
    // canvas.toBlob quietly falls back to PNG for a type it can't encode: check what came back
    for (const f of ["webp", "avif", "heic"] as const) {
      const b = await new Promise<Blob | null>(res => c.toBlob(res, FORMAT_INFO[f].mime, 0.8)).catch(() => null);
      if (b?.type === FORMAT_INFO[f].mime) formats.push(f);
    }
    let deep = false, maxTexture = 4096;
    try {
      const g = document.createElement("canvas").getContext("webgl2");
      if (g) { deep = !!g.getExtension("EXT_color_buffer_float") && canDeflate(); maxTexture = g.getParameter(g.MAX_TEXTURE_SIZE); g.getExtension("WEBGL_lose_context")?.loseContext(); }
    } catch { /* no WebGL2 */ }
    return { formats, deep, canvasArea: canvasAreaLimit(), maxTexture };
  })();
}

/** Rough bytes per pixel, measured on Kinora exports with film grain (grain doesn't compress well). */
export function estimateBytes(c: PhotoChoice, w: number, h: number): number {
  const px = w * h, q = c.quality;
  // JPEG: 4:4:4 at quality >= 90 (the streaming encoder; the canvas one is a little smaller), 4:2:0 below
  const jpegBpp = q >= 0.9 ? 0.03 + 0.22 * Math.pow(q / 0.92, 8) : 0.03 + 0.2 * Math.pow(q / 0.92, 6);
  const bpp = c.format === "jpeg" ? jpegBpp
    : c.format === "webp" ? jpegBpp * 0.65
    : c.format === "avif" ? jpegBpp * 0.45
    : c.format === "heic" ? jpegBpp * 0.5
    : c.format === "png" ? (c.depth === 16 ? 4.5 : 1.2)
    : c.tiffDeflate ? (c.depth === 16 ? 4.5 : 1.25) : 3 * (c.depth / 8);
  return Math.round(px * bpp + 3000);
}

/** Above roughly this size a finished photo is worth a warning before it renders (~25 MB). */
export const OVERSIZE_PHOTO_BYTES = 25_000_000;

/**
 * A one-line warning for the choices JPEG beats on size alone — full-size
 * PNG/TIFF run to tens of MB, which makes share sheets slow and downloads
 * easy to lose — or null when the choice is a reasonable size.
 */
export function oversizeWarning(c: PhotoChoice, w: number, h: number): string | null {
  if (c.format !== "png" && c.format !== "tiff") return null;
  const est = estimateBytes(c, w, h);
  if (est <= OVERSIZE_PHOTO_BYTES) return null;
  return `This ${FORMAT_INFO[c.format].label} will be about ${Math.round(est / 1e6)} MB — JPEG keeps the same pixels at a fraction of the size.`;
}

/** Output size for an estimate, from the source size and crop (no decode). */
export function exportSize(srcW: number, srcH: number, crop: [number, number, number, number], size: SizeId) {
  const s = SIZE_CHOICES.find(x => x.id === size)?.choice ?? { kind: "original" as const };
  return planSize(srcW, srcH, crop, s);
}

/** Why this choice can't be written here (too large for a canvas-encoded format), or null. */
export function blockedReason(c: PhotoChoice, w: number, h: number, caps: PhotoCaps): string | null {
  const f = c.format;
  if ((f === "webp" || f === "avif" || f === "heic") && (w * h > caps.canvasArea || (f === "webp" && Math.max(w, h) > 16383))) {
    return `This browser can't save ${FORMAT_INFO[f].label} this large (${w} × ${h}). Choose JPEG, PNG or TIFF, or a smaller size.`;
  }
  return null;
}

const KEY = "kinora.export.photo.v1";
export function loadPhotoChoice(): PhotoChoice {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) || "null");
    if (v && typeof v === "object" && v.format in FORMAT_INFO) return { ...DEFAULT_PHOTO_CHOICE, ...v };
  } catch { /* storage blocked or bad JSON */ }
  return { ...DEFAULT_PHOTO_CHOICE };
}
export function savePhotoChoice(c: PhotoChoice) { try { localStorage.setItem(KEY, JSON.stringify(c)); } catch { /* private mode */ } }

export interface PhotoExportResult { blob: Blob; ext: string; width: number; height: number; plan: HiresPlan; encoder: string }

/** Render and encode the finished photo. */
export async function exportPhoto(base: Omit<HiresOptions, "size" | "depth">, c: PhotoChoice, opts: { tag?: ColorTag; forceStream?: boolean } = {}): Promise<PhotoExportResult> {
  const tag = opts.tag ?? "srgb";
  const info = FORMAT_INFO[c.format];
  const size = SIZE_CHOICES.find(x => x.id === c.size)?.choice ?? { kind: "original" as const };
  const deep = info.deep && c.depth === 16;
  let result: (() => Promise<Blob>) | null = null;
  let encoder = "";
  const plan = await renderHires({ ...base, size, depth: deep ? 16 : 8 }, (p) => {
    const W = p.width, H = p.height;
    if (c.format === "png") {
      const w = new PngWriter(W, H, deep ? 16 : 8, tag); encoder = `png${deep ? 16 : 8}`;
      result = () => w.finish();
      return (s: Strip) => w.push(s);
    }
    if (c.format === "tiff") {
      const w = new TiffWriter(W, H, deep ? 16 : 8, c.tiffDeflate && canDeflate(), tag); encoder = `tiff${deep ? 16 : 8}${c.tiffDeflate ? "-deflate" : ""}`;
      result = () => w.finish();
      return (s: Strip) => w.push(s);
    }
    if (c.format === "jpeg" && (opts.forceStream || W * H > nativeJpegArea())) {
      const e = new JpegStreamEncoder(W, H, c.quality, tag); encoder = "jpeg-stream";
      result = async () => e.finish();
      return (s: Strip) => e.push(s);
    }
    // Canvas encoders: the whole picture in one 2D canvas
    if (W * H > canvasAreaLimit()) throw new Error(`${info.label} can't be written at ${W} × ${H} in this browser. Choose JPEG, PNG or TIFF, or a smaller size.`);
    const cv = document.createElement("canvas"); cv.width = W; cv.height = H;
    const ctx = cv.getContext("2d");
    if (!ctx) throw new Error("This browser couldn't make a canvas that large. Choose a smaller size.");
    encoder = `canvas-${c.format}`;
    result = async () => {
      const b = await new Promise<Blob | null>(res => cv.toBlob(res, info.mime, c.quality));
      cv.width = cv.height = 1; // free the pixels now
      if (!b || b.type !== info.mime) throw new Error(`This browser couldn't encode ${info.label}.`);
      return c.format === "jpeg" ? tagJpeg(b, tag) : b;
    };
    return (s: Strip) => {
      const d = s.data as Uint8Array;
      ctx.putImageData(new ImageData(new Uint8ClampedArray(d.buffer, d.byteOffset, d.length), W, s.rows), 0, s.y);
    };
  });
  const blob = await (result as unknown as () => Promise<Blob>)();
  return { blob, ext: info.ext, width: plan.width, height: plan.height, plan, encoder };
}

/** File name suffix for a size and depth, e.g. "_x2", "_3000px", "_16bit". */
export function fileSuffix(c: PhotoChoice): string {
  const s = c.size === "x1.5" ? "_x1.5" : c.size === "x2" ? "_x2" : c.size.startsWith("long") ? `_${c.size.slice(4)}px` : "";
  return s + (FORMAT_INFO[c.format].deep && c.depth === 16 ? "_16bit" : "");
}
