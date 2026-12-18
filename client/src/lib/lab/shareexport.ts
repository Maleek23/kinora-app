/**
 * Share before/after: the one-tap social export.
 *
 * A 9:16 still built from the same split render as the Before/After exports
 * (BAComposer, so the grade is the app's own pipeline), finished with the
 * things a post needs and a clean export doesn't: BEFORE and look-name pills,
 * a footer with the "Made with Kinora" credit, and — when the edit has a
 * recipe code — the code as text plus a QR of its /r/ link, so a viewer can
 * open the exact look. Photos only; there is no video path here.
 */
import { BAComposer, type BAExportCommon } from "./beforeafter";
import { drawQr, qrEncode } from "../qr";
import { recipeLink } from "./recipecode";

/** Canvas geometry for a share still of the given width: 9:16, picture on top, credit footer below. Pure, so it can be tested. */
export function shareCanvasLayout(width = 1080) {
  const w = Math.max(2, Math.round(width / 2) * 2);
  const h = Math.round((w * 16) / 9 / 2) * 2;
  const footerH = Math.round(h * 0.1);
  return { w, h, pictureH: h - footerH, footerH, qrSide: Math.round(footerH * 0.75) };
}

/** Where the composed picture sits: scaled to fit whole inside the region above the footer, centred horizontally. Pure, so it can be tested. */
export function sharePictureRect(canvasW: number, pictureH: number, compW: number, compH: number) {
  const s = Math.min(canvasW / compW, pictureH / compH);
  const w = Math.round(compW * s), h = Math.round(compH * s);
  return { x: Math.round((canvasW - w) / 2), y: Math.round((pictureH - h) / 2), w, h };
}

export type FileShareOutcome = "shared" | "cancelled";

/** The slice of Navigator the share path needs (injectable, so the outcome logic can be tested). */
export interface FileShareNavigator {
  canShare?: (data: { files: File[] }) => boolean;
  share: (data: { files: File[] }) => Promise<void>;
}

/** True when a share rejection means the person closed the share sheet. */
export const isShareAbort = (e: unknown): boolean => (e as { name?: unknown } | null)?.name === "AbortError";

/** Whether this browser can hand the file to the share sheet at all. */
export function canShareFile(file: File, nav: FileShareNavigator = navigator): boolean {
  return !!nav.canShare?.({ files: [file] });
}

/**
 * Hand a ready file to the share sheet. The navigator call happens synchronously
 * inside this call — no awaits before it — so it keeps the tap's user activation
 * on iOS Safari. Resolves "cancelled" when the person closes the sheet; any
 * other failure rejects, so the caller decides what happens next.
 */
export function shareFile(file: File, nav: FileShareNavigator = navigator): Promise<FileShareOutcome> {
  let p: Promise<void>;
  try { p = nav.share({ files: [file] }); }
  catch (e) { return isShareAbort(e) ? Promise.resolve("cancelled") : Promise.reject(e); }
  return Promise.resolve(p).then(
    () => "shared" as const,
    (e: unknown) => { if (isShareAbort(e)) return "cancelled" as const; throw e; },
  );
}

export interface ShareStillResult { blob: Blob; w: number; h: number }

const INK = "#0b0b0c";

/** A pill like the Before/After labels: dark, rounded, white caps text. Returns its width. */
function pill(ctx: CanvasRenderingContext2D, text: string, x: number, yBottom: number, align: "left" | "right") {
  const k = 1; // the share canvas is authored at 1080 wide
  ctx.save();
  ctx.font = `600 ${Math.round(26 * k)}px Inter, "Helvetica Neue", Arial, sans-serif`;
  (ctx as unknown as { letterSpacing?: string }).letterSpacing = `${(2.4 * k).toFixed(1)}px`;
  const tw = ctx.measureText(text).width, ph = 48 * k, px = 18 * k;
  const bw = tw + px * 2;
  const bx = align === "left" ? x : x - bw;
  ctx.fillStyle = "rgba(0,0,0,0.38)";
  ctx.beginPath(); ctx.roundRect(bx, yBottom - ph, bw, ph, ph / 2); ctx.fill();
  ctx.fillStyle = "#fff"; ctx.textBaseline = "middle"; ctx.textAlign = "left";
  ctx.fillText(text, bx + px, yBottom - ph / 2 + 1 * k);
  ctx.restore();
  return bw;
}

/** The current photo as a ready-to-post before/after still (JPEG, 1080×1920 by default). */
export async function exportShareStill(img: ImageBitmap, x: BAExportCommon, recipeCode?: string | null): Promise<ShareStillResult> {
  const { w, h, pictureH, footerH, qrSide } = shareCanvasLayout();
  const comp = new BAComposer(
    { ...x.opts, size: 1080, mode: "split", format: "9x16", fit: "crop", labels: "none", angle: 0, handle: true },
    img.width, img.height, x.cropFor(img.width, img.height),
  );
  try {
    comp.gl.setImage(img);
    comp.gl.setLut(x.lut, x.lutSize, x.headLut ? { data: x.headLut, size: x.lutSize } : null);
    comp.draw({ ...x.state, outScale: img.width / (x.previewWidth || img.width) }, 0, 1);

    const out = document.createElement("canvas");
    out.width = w; out.height = h;
    const ctx = out.getContext("2d")!;
    // The whole composed picture is scaled to fit inside the region above the
    // footer (sharePictureRect) and drawn there; the footer band below it is
    // solid credit space, so nothing of the photo sits under the footer.
    ctx.fillStyle = INK;
    ctx.fillRect(0, 0, w, h);
    const pic = sharePictureRect(w, pictureH, comp.out.width, comp.out.height);
    ctx.drawImage(comp.out, pic.x, pic.y, pic.w, pic.h);

    const pad = 44;
    const picBottom = pic.y + pic.h - 28;
    pill(ctx, "BEFORE", pic.x + pad, picBottom, "left");
    pill(ctx, (x.opts.lookName || "After").toUpperCase(), pic.x + pic.w - pad, picBottom, "right");

    // Footer: the credit, the recipe (text + QR) when there is one.
    ctx.fillStyle = INK;
    ctx.fillRect(0, pictureH, w, footerH);
    const midY = pictureH + footerH / 2;
    ctx.fillStyle = "#fff"; ctx.textBaseline = "middle"; ctx.textAlign = "left";
    ctx.font = `700 34px Inter, "Helvetica Neue", Arial, sans-serif`;
    (ctx as unknown as { letterSpacing?: string }).letterSpacing = "3px";
    ctx.fillText("MADE WITH KINORA", pad, midY - 24);
    ctx.font = `500 22px Inter, "Helvetica Neue", Arial, sans-serif`;
    (ctx as unknown as { letterSpacing?: string }).letterSpacing = "0px";
    ctx.fillStyle = "rgba(255,255,255,0.72)";
    ctx.fillText(recipeCode ? `Get this look — recipe ${recipeCode}` : "Film looks for photo and video", pad, midY + 26);
    if (recipeCode) {
      try {
        drawQr(ctx, qrEncode(recipeLink(recipeCode)), w - pad - qrSide, pictureH + (footerH - qrSide) / 2, qrSide, "#131312", "#FFFFFF");
      } catch { /* a code that won't fit a QR still travels as the text above */ }
    }

    const blob = await new Promise<Blob>((res, rej) => out.toBlob(b => (b ? res(b) : rej(new Error("The image couldn't be encoded."))), "image/jpeg", 0.92));
    x.onProgress?.(1);
    return { blob, w, h };
  } finally { comp.dispose(); }
}
