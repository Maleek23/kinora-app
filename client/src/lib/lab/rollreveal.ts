/**
 * The roll reveal: when a roll comes back from the lab, two things to share.
 *  - A contact sheet: every frame on strips of film (sprocket holes, frame
 *    numbers, the look's edge code), with the Kinora mark and a link.
 *  - A 9:16 "develop reveal" video: a title card, then frames developing one
 *    by one from a dark negative into the print, ending on the contact sheet.
 * Everything is drawn and encoded on the device; nothing uploads.
 */
import { bakeLut, sampleCustom, type CustomLut, type LabParams } from "./pipeline";
import type { GalleryItem } from "./gallery";
import { isVideo } from "./video";
import { pickCodec } from "./beforeafter";

export interface RevealFrame { canvas: HTMLCanvasElement; latent: HTMLCanvasElement; n: number }
export interface RevealMeta { rollName: string; lookName: string; lookCode: string; date: string; link: string; total: number }
export type SheetSize = "post" | "story";
export const SHEET_SIZES: Record<SheetSize, { w: number; h: number; label: string }> = {
  post: { w: 1080, h: 1350, label: "Post 4:5" },
  story: { w: 1080, h: 1920, label: "Story 9:16" },
};

const INK = "#FFF7EE", AMBER = "#FF9A3C", BG = "#0E0B09", BAND = "#1C1410";
const font = (v: string, fallback: string) => {
  try { return getComputedStyle(document.documentElement).getPropertyValue(v).trim() || fallback; } catch { return fallback; }
};
const SERIF = () => font("--dk-f-serif", "Georgia, serif");
const COND = () => font("--dk-f-cond", "'Arial Narrow', sans-serif");

/** One frame through its own edit (colour, 33-point), at most `edge` px, plus its latent "negative" for the reveal. */
export async function renderFrame(it: GalleryItem, edge: number): Promise<{ canvas: HTMLCanvasElement; latent: HTMLCanvasElement }> {
  const bmp = await createImageBitmap(it.blob, { imageOrientation: "from-image" } as ImageBitmapOptions);
  const k = Math.min(1, edge / Math.max(bmp.width, bmp.height));
  const w = Math.max(1, Math.round(bmp.width * k)), h = Math.max(1, Math.round(bmp.height * k));
  const c = document.createElement("canvas"); c.width = w; c.height = h;
  const ctx = c.getContext("2d", { willReadFrequently: true })!;
  ctx.drawImage(bmp, 0, 0, w, h); bmp.close?.();
  const img = ctx.getImageData(0, 0, w, h), d = img.data;
  const lut: CustomLut = { size: 33, data: bakeLut({ ...(it.params as LabParams), grain: 0, halation: 0 }, it.custom ?? null, 33), title: "roll" };
  const latent = ctx.createImageData(w, h), L = latent.data;
  const memo = new Map<number, number[]>();
  for (let i = 0; i < d.length; i += 4) {
    const key = (d[i] << 16) | (d[i + 1] << 8) | d[i + 2];
    let v = memo.get(key);
    if (!v) { v = sampleCustom(lut, [d[i] / 255, d[i + 1] / 255, d[i + 2] / 255]); memo.set(key, v); }
    const r = v[0] * 255, g = v[1] * 255, b = v[2] * 255;
    d[i] = r + 0.5; d[i + 1] = g + 0.5; d[i + 2] = b + 0.5;
    // Latent image under the safelight: an inverted, low-contrast, amber-dark negative
    const y = 255 - (0.2126 * r + 0.7152 * g + 0.0722 * b);
    L[i] = 20 + y * 0.38; L[i + 1] = 10 + y * 0.2; L[i + 2] = 6 + y * 0.08; L[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  const lc = document.createElement("canvas"); lc.width = w; lc.height = h;
  lc.getContext("2d")!.putImageData(latent, 0, 0);
  return { canvas: c, latent: lc };
}

/** Render every photo on the roll (videos are skipped), in shooting order. */
export async function renderRoll(items: GalleryItem[], onProgress?: (f: number) => void, edge = 900): Promise<RevealFrame[]> {
  const shots = [...items].sort((a, b) => a.created - b.created).map((it, i) => ({ it, n: i + 1 })).filter(x => !isVideo(x.it.blob));
  const out: RevealFrame[] = [];
  for (let i = 0; i < shots.length; i++) {
    try { const r = await renderFrame(shots[i].it, edge); out.push({ ...r, n: shots[i].n }); } catch { /* unreadable frame: leave it out */ }
    onProgress?.((i + 1) / shots.length);
    await new Promise(r => setTimeout(r, 0)); // keep the page responsive
  }
  return out;
}

/** Draw `src` to cover the box (centre crop). */
function cover(ctx: CanvasRenderingContext2D, src: CanvasImageSource & { width: number; height: number }, x: number, y: number, w: number, h: number) {
  const s = Math.max(w / src.width, h / src.height), sw = w / s, sh = h / s;
  ctx.drawImage(src, (src.width - sw) / 2, (src.height - sh) / 2, sw, sh, x, y, w, h);
}

function columnsFor(n: number, size: SheetSize): number {
  if (size === "story") return n <= 6 ? 2 : n <= 15 ? 3 : n <= 28 ? 4 : 5;
  return n <= 4 ? 2 : n <= 12 ? 3 : n <= 24 ? 4 : 5;
}

/** The contact sheet as a canvas (post 1080×1350 or story 1080×1920). */
export function drawContactSheet(frames: RevealFrame[], m: RevealMeta, size: SheetSize = "post"): HTMLCanvasElement {
  const { w: W, h: H } = SHEET_SIZES[size];
  const c = document.createElement("canvas"); c.width = W; c.height = H;
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = BG; ctx.fillRect(0, 0, W, H);
  // A safelight glow from the top
  const g = ctx.createRadialGradient(W / 2, -H * 0.1, 10, W / 2, -H * 0.1, H * 0.7);
  g.addColorStop(0, "rgba(255,154,60,0.16)"); g.addColorStop(1, "rgba(255,154,60,0)");
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);

  const pad = 56;
  ctx.textBaseline = "alphabetic";
  ctx.fillStyle = AMBER; ctx.font = `700 26px ${COND()}`;
  ctx.fillText(`KINORA · ${m.total} EXP · ${m.date.toUpperCase()}`.split("").join(String.fromCharCode(8202)), pad, pad + 26);
  ctx.fillStyle = INK; ctx.font = `400 ${size === "story" ? 96 : 84}px ${SERIF()}`;
  ctx.fillText(m.rollName, pad, pad + 26 + (size === "story" ? 104 : 92), W - pad * 2);
  ctx.fillStyle = "rgba(255,247,238,0.6)"; ctx.font = `500 30px ${COND()}`;
  const head = pad + 26 + (size === "story" ? 104 : 92) + 48;
  ctx.fillText(`Developed in ${m.lookName}`, pad, head, W - pad * 2);

  // Strips
  const foot = 120, top = head + 36, avail = H - top - foot;
  const n = Math.max(1, frames.length), cols = columnsFor(n, size), rows = Math.ceil(n / cols);
  const gap = 10, stripPad = 26; // band above and below each row for sprockets and numbers
  const fw = (W - pad * 2 - gap * (cols - 1)) / cols;
  let fh = fw * (2 / 3);
  const rowH = () => fh + stripPad * 2;
  if (rows * rowH() + (rows - 1) * 8 > avail) fh = Math.max(40, (avail - (rows - 1) * 8) / rows - stripPad * 2);
  const fwFit = Math.min(fw, fh * 1.5);
  const rowsTop = top + Math.max(0, (avail - (rows * rowH() + (rows - 1) * 8)) / 2);
  for (let r = 0; r < rows; r++) {
    const y = rowsTop + r * (rowH() + 8);
    ctx.fillStyle = BAND; ctx.fillRect(pad - 14, y, W - (pad - 14) * 2, rowH());
    // Sprocket holes along both edges
    ctx.fillStyle = BG;
    for (let x = pad - 4; x < W - pad; x += 26) { ctx.fillRect(x, y + 6, 13, 10); ctx.fillRect(x, y + rowH() - 16, 13, 10); }
    for (let k = 0; k < cols; k++) {
      const i = r * cols + k; const f = frames[i]; if (!f) continue;
      const x = pad + k * (fw + gap) + (fw - fwFit) / 2;
      ctx.fillStyle = "#050404"; ctx.fillRect(x, y + stripPad, fwFit, fh);
      cover(ctx, f.canvas, x, y + stripPad, fwFit, fh);
      ctx.fillStyle = "rgba(255,154,60,0.85)"; ctx.font = `700 15px ${COND()}`;
      ctx.fillText(`${f.n}`, x + 2, y + stripPad + fh + 17);
      ctx.fillText(`${f.n}A`, x + fwFit - 26, y + stripPad + fh + 17);
    }
    ctx.fillStyle = "rgba(255,154,60,0.5)"; ctx.font = `700 13px ${COND()}`;
    ctx.fillText(`KINORA ▸ ${m.lookCode} ▸ SAFETY FILM`, pad + 4, y + 22);
  }

  // Footer: the mark and the link
  ctx.fillStyle = INK; ctx.font = `700 34px ${COND()}`;
  ctx.fillText("K I N O R A", pad, H - pad);
  ctx.fillStyle = "rgba(255,247,238,0.65)"; ctx.font = `500 26px ${COND()}`;
  const link = m.link.replace(/^https?:\/\//, "");
  const lw = ctx.measureText(link).width;
  ctx.fillText(link, W - pad - lw, H - pad);
  return c;
}

export function canvasPng(c: HTMLCanvasElement): Promise<Blob> {
  return new Promise((res, rej) => c.toBlob(b => (b ? res(b) : rej(new Error("The image couldn't be written."))), "image/png"));
}

/** Up to `max` frames spread across the roll, always including the first and last. */
export function pickFrames<T>(frames: T[], max = 12): T[] {
  if (frames.length <= max) return frames;
  return Array.from({ length: max }, (_, i) => frames[Math.round((i * (frames.length - 1)) / (max - 1))]);
}

/** The develop-reveal video, 1080×1920 at 30 fps (MP4, or WebM where MP4 can't be encoded). */
export async function revealVideo(frames: RevealFrame[], m: RevealMeta, onProgress?: (f: number) => void): Promise<{ blob: Blob; ext: "mp4" | "webm" }> {
  if (typeof VideoEncoder === "undefined") throw new Error("The reveal video needs a browser that can encode video: Chrome, Edge or Safari 17+.");
  const mb = await import("mediabunny");
  const W = 1080, H = 1920, fps = 30;
  const c = document.createElement("canvas"); c.width = W; c.height = H;
  const ctx = c.getContext("2d")!;
  const { codec, ext, bitrate, format } = await pickCodec(mb, W, H, fps);
  const target = new mb.BufferTarget();
  const output = new mb.Output({ format, target });
  const source = new mb.CanvasSource(c, { codec, bitrate });
  output.addVideoTrack(source, { frameRate: fps });
  await output.start();

  const shown = pickFrames(frames, 12);
  const sheet = drawContactSheet(frames, m, "story");
  const TITLE = 1.2, DEV = 0.7, HOLD = 0.4, END = 2.4;
  const total = TITLE + shown.length * (DEV + HOLD) + END;
  const nFrames = Math.round(total * fps);
  const ease = (t: number) => t * t * (3 - 2 * t);
  const glow = (a: number) => { const g = ctx.createRadialGradient(W / 2, H * 0.32, 20, W / 2, H * 0.32, H * 0.75); g.addColorStop(0, `rgba(255,110,30,${0.32 * a})`); g.addColorStop(1, "rgba(255,110,30,0)"); ctx.fillStyle = g; ctx.fillRect(0, 0, W, H); };

  for (let i = 0; i < nFrames; i++) {
    const t = i / fps;
    ctx.fillStyle = "#070504"; ctx.fillRect(0, 0, W, H);
    if (t < TITLE) {
      const a = ease(Math.min(1, t / 0.5));
      glow(a);
      ctx.globalAlpha = a;
      ctx.fillStyle = AMBER; ctx.font = `700 34px ${COND()}`; ctx.textAlign = "center";
      ctx.fillText(`ROLL · ${m.total} EXP`, W / 2, H * 0.42);
      ctx.fillStyle = INK; ctx.font = `400 120px ${SERIF()}`;
      ctx.fillText(m.rollName, W / 2, H * 0.42 + 140, W - 120);
      ctx.fillStyle = "rgba(255,247,238,0.6)"; ctx.font = `500 34px ${COND()}`;
      ctx.fillText("Developing…", W / 2, H * 0.42 + 210);
      ctx.globalAlpha = 1; ctx.textAlign = "left";
    } else if (t < total - END) {
      const k = Math.floor((t - TITLE) / (DEV + HOLD)), f = shown[Math.min(k, shown.length - 1)];
      const local = t - TITLE - k * (DEV + HOLD), p = ease(Math.min(1, local / DEV));
      glow(1 - p * 0.7);
      const fw = W - 120, fh = Math.min(H * 0.62, fw * (f.canvas.height / f.canvas.width));
      const s = 1.04 - 0.04 * p, x = (W - fw * s) / 2, y = H * 0.44 - (fh * s) / 2;
      ctx.globalAlpha = 1 - p; cover(ctx, f.latent, x, y, fw * s, fh * s);
      ctx.globalAlpha = p; cover(ctx, f.canvas, x, y, fw * s, fh * s);
      ctx.globalAlpha = 1;
      // Frame counter, like the camera's LCD
      ctx.fillStyle = AMBER; ctx.font = `700 40px ${COND()}`; ctx.textAlign = "center";
      ctx.fillText(`FR ${String(f.n).padStart(2, "0")}A  ·  ${m.lookCode}`, W / 2, y + fh * s + 90);
      ctx.fillStyle = "rgba(255,247,238,0.55)"; ctx.font = `500 30px ${COND()}`;
      ctx.fillText(m.rollName, W / 2, y + fh * s + 140, W - 120);
      ctx.textAlign = "left";
    } else {
      const p = ease(Math.min(1, (t - (total - END)) / 0.6));
      ctx.globalAlpha = p;
      const s = 0.94 + 0.06 * p;
      ctx.drawImage(sheet, (W - W * s) / 2, (H - H * s) / 2, W * s, H * s);
      ctx.globalAlpha = 1;
    }
    await source.add(t, 1 / fps);
    onProgress?.(Math.min(0.99, (i + 1) / nFrames));
  }
  source.close();
  await output.finalize();
  const buf = target.buffer;
  if (!buf) throw new Error("The video couldn't be written.");
  onProgress?.(1);
  return { blob: new Blob([buf], { type: format.mimeType }), ext };
}
