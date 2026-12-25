/**
 * Video templates. Two kinds:
 *  - From photos: "From this, to this" and "Flash cuts" are drawn frame by frame
 *    on a canvas and encoded here. The same drawing runs live as the preview.
 *  - From clips: the person's own clips joined with the reel exporter. "Home
 *    video" plays them back from tape; "Low-light clips" darkens them like a
 *    cheap camera in a dim room, the white balance wandering as it hunts.
 * Everything is made on the device; nothing uploads. Photo videos are silent.
 */
import type { Template } from "./templates";
import { cover, quadCells, gridCells, typeLine, type Img } from "./templates";

export const VIDEO_FPS = 30;

// ------------------------------------------------------------ low light

/**
 * White balance hunting, as per-channel gains (0..1, the brightest is 1).
 * Ranges were measured on dim pocket-camera footage: over a clip red/green
 * wanders about 0.92–1.25 and blue/green 1.1–1.45, slowly, with a new starting
 * point after every cut. The gains here are milder, because the look's contrast
 * and the crushed shadows after them stretch the cast back out.
 */
export function driftAt(t: number, clip: number): [number, number, number] {
  const a = clip * 2.399, slow = Math.sin(t * 0.9 + a), wander = Math.sin(t * 0.37 + a * 1.7);
  const rg = 1.02 + 0.05 * slow + 0.025 * wander, bg = 1.09 + 0.05 * Math.sin(t * 0.6 + a * 2.3) + 0.02 * wander;
  const m = Math.max(rg, 1, bg);
  return [rg / m, 1 / m, bg / m];
}

/** How far to pull a clip down so its bright parts sit where a dim room's do. Clips that are already dark are left alone. */
export function lowLightGain(p95: number): number {
  return Math.min(1, Math.max(0.42, 142 / Math.max(1, p95)));
}

/** The 95th-percentile brightness of 8-bit RGBA pixels. */
export function brightness95(d: ArrayLike<number>, step = 4): number {
  const ys: number[] = [];
  for (let i = 0; i < d.length; i += step) ys.push(0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]);
  ys.sort((a, b) => a - b);
  return ys.length ? ys[Math.floor(ys.length * 0.95)] : 255;
}

/** Darken a picture the way Low-light clips darkens a clip. */
export function dimPixels(d: Uint8ClampedArray) {
  const g = lowLightGain(brightness95(d, 4 * 37));
  for (let i = 0; i < d.length; i += 4) { d[i] *= g; d[i + 1] *= g; d[i + 2] *= g; }
}

/** Crush the shadows of a baked colour table (values 0..1), keeping the highlights. */
export function crushLut(lut: Float32Array): Float32Array {
  const out = new Float32Array(lut.length);
  for (let i = 0; i < lut.length; i++) out[i] = Math.pow(Math.max(0, (lut[i] - 0.025) / 0.975), 1.22);
  return out;
}

const MAX_TOTAL = 20;
/** Seconds to keep of each clip: 20 s in all, shared evenly, short clips passing on what they don't use. */
export function clipLengths(durations: number[], total = MAX_TOTAL): number[] {
  const out = durations.map(() => 0);
  let left = total, open = durations.map((_, i) => i);
  while (open.length && left > 0.01) {
    const share = left / open.length, short = open.filter(i => durations[i] <= share);
    if (!short.length) { open.forEach(i => { out[i] = share; }); break; }
    short.forEach(i => { out[i] = durations[i]; left -= durations[i]; });
    open = open.filter(i => !short.includes(i));
  }
  return out;
}

// ------------------------------------------------------------ timelines

const FROM = 2.2, TO = 3.4, STEP = 0.32;      // "From this, to this"
const CUT = 0.5, GRID = 1.6;                  // "Flash cuts"
const PREVIEW_CLIP = 1.8;                     // the low-light preview, per sample

const passes = (n: number) => (n < 6 ? 2 : 1); // a few photos go round twice

/** Length in seconds for n photos. */
export function videoSeconds(t: Template, n: number): number {
  if (t.layout === "fromTo") return FROM + TO;
  if (t.layout === "flashCuts") return n * passes(n) * CUT + GRID;
  return n * PREVIEW_CLIP;
}

/** The moment that sums the video up, for its card. */
export function posterTime(t: Template, n: number): number {
  if (t.layout === "fromTo") return FROM + 1.2;
  if (t.layout === "flashCuts") return videoSeconds(t, n) - 0.4;
  return 0.9;
}

export interface VideoPictures { graded: Img[]; originals: Img[] }

const flash = (ctx: CanvasRenderingContext2D, W: number, H: number, since: number, strength = 1) => {
  const a = since < 0 ? 0 : strength * Math.exp(-since / 0.07);
  if (a < 0.01) return;
  ctx.fillStyle = `rgba(255,252,246,${Math.min(1, a)})`; ctx.fillRect(0, 0, W, H);
};
const settle = (t: number, len: number) => 1 - Math.pow(1 - Math.min(1, Math.max(0, t / len)), 3);

/** Draw cells inside a slight zoom about the centre. */
function zoomed(ctx: CanvasRenderingContext2D, W: number, H: number, s: number, draw: () => void) {
  ctx.save(); ctx.translate(W / 2, H / 2); ctx.scale(s, s); ctx.translate(-W / 2, -H / 2); draw(); ctx.restore();
}

/** One frame of a photo video (and of every video template's preview) at time `s`. */
export function drawVideoFrame(t: Template, ctx: CanvasRenderingContext2D, W: number, H: number, s: number, p: VideoPictures, caption = "") {
  const n = p.graded.length;
  ctx.fillStyle = "#0B0908"; ctx.fillRect(0, 0, W, H);
  if (!n) return;
  if (t.layout === "fromTo") {
    const gap = 6 * W / 1080, cells = quadCells(n, W, H, gap);
    if (s < FROM) {
      zoomed(ctx, W, H, 1 + 0.03 * (s / FROM), () => cells.forEach((c, i) => { if (s >= i * STEP) cover(ctx, p.originals[i], c.x, c.y, c.w, c.h); }));
      typeLine(ctx, "FROM THIS", W, H);
    } else {
      const l = s - FROM;
      zoomed(ctx, W, H, 1.06 - 0.05 * settle(l, TO), () => cells.forEach((c, i) => cover(ctx, p.graded[i], c.x, c.y, c.w, c.h)));
      typeLine(ctx, "TO THIS", W, H);
      flash(ctx, W, H, l);
    }
  } else if (t.layout === "flashCuts") {
    const cuts = n * passes(n), k = Math.floor(s / CUT);
    if (k < cuts) {
      const l = s - k * CUT;
      zoomed(ctx, W, H, 1.09 - 0.07 * settle(l, CUT), () => cover(ctx, p.graded[k % n], 0, 0, W, H));
      flash(ctx, W, H, l, 0.9);
    } else {
      const l = s - cuts * CUT, gap = 6 * W / 1080;
      const cells = n <= 4 ? quadCells(n, W, H, gap) : gridCells(n, W, H, gap);
      cells.forEach((c, i) => cover(ctx, p.graded[i], c.x, c.y, c.w, c.h));
      if (caption.trim()) typeLine(ctx, caption.trim(), W, H);
      flash(ctx, W, H, l);
    }
  } else {
    // Clips: samples swaying as if handheld, under the wandering white balance
    const k = Math.min(n - 1, Math.floor(s / PREVIEW_CLIP)), l = s - k * PREVIEW_CLIP;
    const dx = Math.sin(l * 2.1 + k) * W * 0.012, dy = Math.sin(l * 1.6 + k * 2) * H * 0.008;
    ctx.save(); if (t.layout === "lowLight") ctx.translate(dx, dy);
    zoomed(ctx, W, H, t.layout === "lowLight" ? 1.06 + 0.02 * l : 1, () => cover(ctx, p.graded[k], 0, 0, W, H));
    ctx.restore();
    if (t.layout === "lowLight") multiply(ctx, W, H, driftAt(s * 1.6, k));
  }
}

function multiply(ctx: CanvasRenderingContext2D, W: number, H: number, [r, g, b]: [number, number, number]) {
  ctx.save(); ctx.globalCompositeOperation = "multiply";
  ctx.fillStyle = `rgb(${Math.round(r * 255)},${Math.round(g * 255)},${Math.round(b * 255)})`;
  ctx.fillRect(0, 0, W, H); ctx.restore();
}

// ------------------------------------------------------------ making the file

export interface TemplateResult { blob: Blob; ext: "jpg" | "mp4" | "webm"; notice?: string }
const NO_VIDEO = "This browser can't make videos. Try Chrome, Edge or Safari 17+.";
const stopIf = (signal?: AbortSignal) => { if (signal?.aborted) throw new DOMException("Cancelled", "AbortError"); };

/** Encode a photo video. */
export async function encodePhotoVideo(t: Template, p: VideoPictures, caption: string, onProgress: (f: number) => void, signal?: AbortSignal): Promise<TemplateResult> {
  if (typeof VideoEncoder === "undefined") throw new Error(NO_VIDEO);
  const [mb, { pickCodec }] = await Promise.all([import("mediabunny"), import("./beforeafter")]);
  const { w: W, h: H } = t.size;
  const c = document.createElement("canvas"); c.width = W; c.height = H;
  const ctx = c.getContext("2d")!; ctx.imageSmoothingQuality = "high";
  const { codec, ext, bitrate, format } = await pickCodec(mb, W, H, VIDEO_FPS);
  const target = new mb.BufferTarget(), output = new mb.Output({ format, target });
  const source = new mb.CanvasSource(c, { codec, bitrate });
  output.addVideoTrack(source, { frameRate: VIDEO_FPS });
  try {
    await output.start();
    const frames = Math.round(videoSeconds(t, p.graded.length) * VIDEO_FPS);
    for (let i = 0; i < frames; i++) {
      stopIf(signal);
      drawVideoFrame(t, ctx, W, H, i / VIDEO_FPS, p, caption);
      await source.add(i / VIDEO_FPS, 1 / VIDEO_FPS);
      onProgress((i + 1) / frames);
    }
    source.close();
    await output.finalize();
  } catch (e) { await output.cancel().catch(() => {}); throw e; }
  if (!target.buffer) throw new Error("The video couldn't be written.");
  return { blob: new Blob([target.buffer], { type: format.mimeType }), ext };
}

/** Length and brightness (95th percentile, 0–255) of a clip, from a few of its frames. */
async function readClip(clip: Blob): Promise<{ seconds: number; p95: number }> {
  const mb = await import("mediabunny");
  const input = new mb.Input({ source: new mb.BlobSource(clip), formats: mb.ALL_FORMATS });
  try {
    const track = await input.getPrimaryVideoTrack();
    if (!track) throw new Error("One of the clips has no picture.");
    if (!(await track.canDecode())) throw new Error("This browser can't read one of the clips. Try an H.264 MP4.");
    const t0 = await track.getFirstTimestamp().catch(() => 0), seconds = Math.max(0.1, (await track.computeDuration()) - t0);
    const c = document.createElement("canvas"); c.width = 48; c.height = 48;
    const g = c.getContext("2d", { willReadFrequently: true })!, sink = new mb.VideoSampleSink(track), ys: number[] = [];
    for (const f of [0.15, 0.5, 0.85]) {
      const s = await sink.getSample(t0 + Math.min(seconds, MAX_TOTAL) * f);
      if (!s) continue;
      s.draw(g, 0, 0, 48, 48); s.close();
      const d = g.getImageData(0, 0, 48, 48).data;
      for (let i = 0; i < d.length; i += 4) ys.push(0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]);
    }
    ys.sort((a, b) => a - b);
    return { seconds, p95: ys.length ? ys[Math.floor(ys.length * 0.95)] : 255 };
  } finally { input.dispose?.(); }
}

/** Join the person's clips into one video in the look, with their own sound. */
export async function makeClips(t: Template, clips: Blob[], lookId: string, onProgress: (f: number) => void, signal?: AbortSignal): Promise<TemplateResult> {
  if (typeof VideoEncoder === "undefined" || typeof VideoDecoder === "undefined") throw new Error(NO_VIDEO);
  const [{ makeReel }, { DEFAULT_PARAMS, bakeLut, pickLook }, { ensureFilmTable }, { textureState }] =
    await Promise.all([import("./reel"), import("./pipeline"), import("./colorworker"), import("./texture")]);
  const info: { seconds: number; p95: number }[] = [];
  for (const c of clips) { stopIf(signal); info.push(await readClip(c)); }
  const dim = t.layout === "lowLight";
  const params = { ...DEFAULT_PARAMS, ...pickLook(DEFAULT_PARAMS, lookId), look: lookId };
  await ensureFilmTable(params);
  const r = await makeReel({
    clips, lengths: clipLengths(info.map(i => i.seconds)),
    lut: dim ? crushLut(bakeLut(params, null, 33)) : bakeLut(params, null, 33), lutSize: 33,
    // no date stamp or frame on moving pictures
    state: { ...textureState({ ...params, dateStamp: false, frame: "none" }, { video: true }), seed: 7 },
    aspect: "9:16", maxEdge: 1280, fps: VIDEO_FPS, signal, onProgress,
    before: dim ? (ctx, w, h, t, k) => {
      const g = lowLightGain(info[k].p95), d = driftAt(t, k);
      multiply(ctx, w, h, [d[0] * g, d[1] * g, d[2] * g]);
    } : undefined,
  });
  return { blob: r.blob, ext: r.ext, notice: r.notice };
}
