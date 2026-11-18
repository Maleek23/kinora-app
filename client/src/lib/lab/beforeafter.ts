/**
 * Before/after: the untouched source next to the finished grade.
 *
 * The renderer does the split itself (RenderState.split / splitTan / before), so
 * the live preview, video playback and these exports all use the same maths.
 * Here: the timing of each animated mode, framing for social formats, the wipe
 * line and labels (drawn on a 2D canvas over the rendered frame), and the video
 * and photo exports.
 */
import { LabRenderer, cropFor, type RenderState } from "./renderer";
import { loadVideoChoice, videoBitrate } from "./video";

export type BAMode = "sweep" | "pingpong" | "reveal" | "split" | "flip" | "toggle";
export type BAFormat = "original" | "9x16" | "1x1" | "4x5";
export type BAFit = "crop" | "fit";
export type BALabels = "none" | "beforeafter" | "look";

export interface BAOptions {
  mode: BAMode;
  format: BAFormat;
  /** How a different aspect is reached: centre-crop, or fit the whole frame over a blurred copy. */
  fit: BAFit;
  labels: BALabels;
  /** Shown as the "after" label when labels = "look". */
  lookName: string;
  /** Tilt of the wipe line, degrees (0–30). */
  angle: number;
  /** A round grip on the wipe line. */
  handle: boolean;
  /** Flip: the cut, in seconds from the start (default: half way). */
  flipAt?: number;
  /** Flip: cut back and forth every N seconds instead of once (0 = once). */
  flipEvery?: number;
  /** Toggle: seconds between cuts (0.5–3). */
  toggleEvery: number;
  /** Toggle: a quick crossfade instead of a hard cut. */
  toggleFade: boolean;
  /** Ping-pong: seconds for one full swing. */
  period?: number;
  /** Photo animation length, seconds (4–8). */
  photoSeconds: number;
  /** Short edge of the output: 1080 (full HD) or 720 (smaller, faster). */
  size?: 1080 | 720;
}

export const BA_DEFAULTS: BAOptions = {
  mode: "sweep", format: "original", fit: "crop", labels: "beforeafter", lookName: "After",
  angle: 0, handle: true, flipEvery: 0, toggleEvery: 1, toggleFade: false, period: 2.5, photoSeconds: 5,
};

export const BA_MODES: { id: BAMode; label: string; hint: string }[] = [
  { id: "sweep", label: "Sweep", hint: "The line wipes across to reveal the look, holds, and wipes back" },
  { id: "pingpong", label: "Ping-pong", hint: "The line swings back and forth" },
  { id: "reveal", label: "Reveal", hint: "One wipe from the original to the look, then the look plays on" },
  { id: "split", label: "Split", hint: "Original on the left, the look on the right, the whole time" },
  { id: "flip", label: "Flip", hint: "A hard cut from the original to the look" },
  { id: "toggle", label: "Toggle", hint: "Cuts between the original and the look on a rhythm" },
];

export const BA_FORMATS: { id: BAFormat; label: string; ratio: number | null }[] = [
  { id: "original", label: "Original", ratio: null },
  { id: "9x16", label: "9:16", ratio: 9 / 16 },
  { id: "1x1", label: "1:1", ratio: 1 },
  { id: "4x5", label: "4:5", ratio: 4 / 5 },
];

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const ease = (x: number) => { x = clamp01(x); return x * x * (3 - 2 * x); };
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** Where the split sits and how much of the frame crossfades to the original, at time t of a clip lasting dur. */
export interface BAFrame {
  /** 0..1 across the picture at mid-height; left of it shows the original. Out of range = all one side. */
  split: number;
  /** 0..1, the whole frame toward the original (Flip and Toggle). */
  before: number;
  /** Whether the wipe line is drawn. */
  line: boolean;
}

/**
 * Timing for each mode. `margin` is how far past 0/1 the split must go for a
 * tilted line to clear the corners (0.5 · tan · h/w).
 */
export function splitAt(o: BAOptions, t: number, dur: number, margin = 0): BAFrame {
  const lo = -margin - 0.002, hi = 1 + margin + 0.002; // fully after / fully before
  const f = dur > 0 ? clamp01(t / dur) : 0;
  const off: BAFrame = { split: lo, before: 0, line: false }; // all look
  switch (o.mode) {
    case "split": return { split: 0.5, before: 0, line: true };
    case "pingpong": {
      const p = Math.max(0.5, o.period ?? 2.5);
      return { split: 0.5 + 0.4 * Math.sin((2 * Math.PI * t) / p), before: 0, line: true };
    }
    case "reveal": {
      if (f < 0.1) return { split: hi, before: 0, line: false };
      if (f < 0.5) { const s = lerp(hi, lo, ease((f - 0.1) / 0.4)); return { split: s, before: 0, line: true }; }
      return off;
    }
    case "sweep": {
      // original → wipe to the look → hold → wipe back, so a photo loops seamlessly
      if (f < 0.08) return { split: hi, before: 0, line: false };
      if (f < 0.4) return { split: lerp(hi, lo, ease((f - 0.08) / 0.32)), before: 0, line: true };
      if (f < 0.76) return off;
      if (f < 0.96) return { split: lerp(lo, hi, ease((f - 0.76) / 0.2)), before: 0, line: true };
      return { split: hi, before: 0, line: false };
    }
    case "flip": {
      const every = o.flipEvery ?? 0;
      if (every > 0) return { split: -1, before: Math.floor(t / every) % 2 === 0 ? 1 : 0, line: false };
      const at = o.flipAt ?? dur / 2;
      return { split: -1, before: t < at ? 1 : 0, line: false };
    }
    case "toggle": {
      const every = Math.min(3, Math.max(0.5, o.toggleEvery || 1));
      const i = Math.floor(t / every), target = i % 2 === 0 ? 1 : 0;
      if (!o.toggleFade || i === 0) return { split: -1, before: target, line: false };
      const fade = Math.min(0.2, every * 0.4), into = t - i * every;
      return { split: -1, before: into >= fade ? target : lerp(1 - target, target, ease(into / fade)), line: false };
    }
  }
}

/** Output size for a format: 1080 wide for the social formats (9:16 is 1080×1920), the source size within 1920×1080 for Original. Even dimensions. */
export function outputSize(format: BAFormat, srcW: number, srcH: number, size: 1080 | 720 = 1080): { w: number; h: number; ratio: number } {
  const fixed = BA_FORMATS.find(f => f.id === format)?.ratio ?? null;
  const even = (x: number) => Math.max(2, Math.round(x / 2) * 2);
  if (fixed) return { w: even(size), h: even(size / fixed), ratio: fixed };
  const k = size / 1080, s = Math.min(1, (1920 * k) / Math.max(srcW, srcH), (1080 * k) / Math.min(srcW, srcH));
  return { w: even(srcW * s), h: even(srcH * s), ratio: srcW / srcH };
}

/** Combine the photo's own crop with a centre-crop to the target ratio. */
function nestCrop(c0: [number, number, number, number], ratio: number, sw: number, sh: number): [number, number, number, number] {
  const c1 = cropFor(ratio, sw * c0[2], sh * c0[3]);
  return [c0[0] + c1[0] * c0[2], c0[1] + c1[1] * c0[3], c0[2] * c1[2], c0[3] * c1[3]];
}

/** Draws one finished before/after frame: grade + split on the GPU, then framing, line and labels in 2D. */
export class BAComposer {
  readonly gl: LabRenderer;
  readonly out: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private glCanvas: HTMLCanvasElement;
  private tiny: HTMLCanvasElement;
  private mid?: HTMLCanvasElement;
  readonly w: number; readonly h: number;
  /** Where the picture sits in the output (fit mode leaves a blurred border). */
  readonly rect: { x: number; y: number; w: number; h: number };
  readonly crop: [number, number, number, number];
  private tan: number;
  readonly margin: number;

  constructor(readonly o: BAOptions, srcW: number, srcH: number, userCrop: [number, number, number, number]) {
    const { w, h, ratio } = outputSize(o.format, srcW * userCrop[2], srcH * userCrop[3], o.size ?? 1080);
    this.w = w; this.h = h;
    this.out = document.createElement("canvas"); this.out.width = w; this.out.height = h;
    this.ctx = this.out.getContext("2d", { willReadFrequently: true })!;
    this.glCanvas = document.createElement("canvas");
    this.gl = new LabRenderer(this.glCanvas);
    this.tiny = document.createElement("canvas");
    const picAspect = (srcW * userCrop[2]) / (srcH * userCrop[3]);
    if (o.format === "original" || o.fit === "crop") {
      this.crop = o.format === "original" ? userCrop : nestCrop(userCrop, ratio, srcW, srcH);
      this.rect = { x: 0, y: 0, w, h };
    } else {
      this.crop = userCrop;
      let pw = w, ph = w / picAspect;
      if (ph > h) { ph = h; pw = h * picAspect; }
      pw = Math.round(pw / 2) * 2; ph = Math.round(ph / 2) * 2;
      this.rect = { x: Math.round((w - pw) / 2), y: Math.round((h - ph) / 2), w: pw, h: ph };
    }
    this.tan = Math.tan((Math.min(30, Math.max(0, o.angle)) * Math.PI) / 180);
    this.margin = 0.5 * this.tan * (this.rect.h / this.rect.w);
  }

  /** Render the frame at time t (seconds) of a piece lasting dur. The source must already be set on `gl`. */
  draw(state: Omit<RenderState, "crop" | "device">, t: number, dur: number) {
    const { o, ctx, rect } = this;
    const f = splitAt(o, t, dur, this.margin);
    this.gl.render({ ...state, crop: this.crop, device: null, split: f.split, splitTan: this.tan, before: f.before }, rect.w, rect.h);
    if (rect.w !== this.w || rect.h !== this.h) {
      // blurred, slightly darkened copy of the same frame behind the fitted picture: blur small, then scale up smoothly
      const tw = 96, th = Math.max(2, Math.round((tw * this.h) / this.w));
      if (this.tiny.width !== tw) { this.tiny.width = tw; this.tiny.height = th; }
      const tctx = this.tiny.getContext("2d")!;
      const cover = Math.max(tw / rect.w, th / rect.h);
      tctx.imageSmoothingEnabled = true; tctx.imageSmoothingQuality = "high";
      const canFilter = "filter" in tctx;
      if (canFilter) tctx.filter = "blur(3px)";
      // overdraw past the edges so the blur doesn't pull in transparent black
      const bw = rect.w * cover * 1.15, bh = rect.h * cover * 1.15;
      tctx.drawImage(this.glCanvas, (tw - bw) / 2, (th - bh) / 2, bw, bh);
      if (canFilter) tctx.filter = "none";
      ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = "high";
      // two upscale steps read as a soft blur even where canvas filters aren't supported
      const mid = this.mid ??= document.createElement("canvas");
      if (mid.width !== tw * 4) { mid.width = tw * 4; mid.height = th * 4; }
      const mctx = mid.getContext("2d")!; mctx.imageSmoothingEnabled = true; mctx.imageSmoothingQuality = "high";
      mctx.drawImage(this.tiny, 0, 0, mid.width, mid.height);
      ctx.drawImage(mid, 0, 0, this.w, this.h);
      ctx.fillStyle = "rgba(0,0,0,0.28)"; ctx.fillRect(0, 0, this.w, this.h);
    }
    ctx.drawImage(this.glCanvas, rect.x, rect.y, rect.w, rect.h);
    const inPicture = f.split > -this.margin && f.split < 1 + this.margin;
    if (f.line && inPicture) this.drawLine(f.split);
    if (o.labels !== "none") this.drawLabels(f, inPicture);
  }

  private get scale() { return Math.min(this.w, this.h) / 1080; }

  /** x of the line at output row y, for a split at s. */
  private lineX(s: number, y: number) {
    const { rect } = this;
    return rect.x + s * rect.w - (y - (rect.y + rect.h / 2)) * this.tan;
  }

  private drawLine(s: number) {
    const { ctx, rect } = this, k = Math.max(0.5, this.scale);
    ctx.save();
    ctx.beginPath(); ctx.rect(rect.x, rect.y, rect.w, rect.h); ctx.clip();
    ctx.shadowColor = "rgba(0,0,0,0.45)"; ctx.shadowBlur = 10 * k;
    ctx.strokeStyle = "rgba(255,255,255,0.95)"; ctx.lineWidth = Math.max(2, Math.round(2.5 * k));
    ctx.beginPath(); ctx.moveTo(this.lineX(s, rect.y), rect.y); ctx.lineTo(this.lineX(s, rect.y + rect.h), rect.y + rect.h); ctx.stroke();
    if (this.o.handle) {
      const cy = rect.y + rect.h / 2, cx = this.lineX(s, cy), r = 26 * k;
      ctx.fillStyle = "rgba(255,255,255,0.96)";
      ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fill();
      ctx.shadowColor = "transparent";
      ctx.fillStyle = "rgba(20,20,22,0.85)";
      const a = 7 * k, g = 5 * k;
      ctx.beginPath(); ctx.moveTo(cx - g, cy - a); ctx.lineTo(cx - g - a, cy); ctx.lineTo(cx - g, cy + a); ctx.closePath(); ctx.fill();
      ctx.beginPath(); ctx.moveTo(cx + g, cy - a); ctx.lineTo(cx + g + a, cy); ctx.lineTo(cx + g, cy + a); ctx.closePath(); ctx.fill();
    }
    ctx.restore();
  }

  private pill(text: string, x: number, y: number, align: "left" | "right" | "center", alpha: number) {
    if (alpha <= 0.01) return;
    const { ctx } = this, k = Math.max(0.5, this.scale);
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.font = `600 ${Math.round(24 * k)}px Inter, "Helvetica Neue", Arial, sans-serif`;
    (ctx as unknown as { letterSpacing?: string }).letterSpacing = `${(2.4 * k).toFixed(1)}px`;
    const tw = ctx.measureText(text).width, ph = 46 * k, px = 18 * k;
    const bw = tw + px * 2;
    const bx = align === "left" ? x : align === "right" ? x - bw : x - bw / 2;
    ctx.fillStyle = "rgba(0,0,0,0.38)";
    ctx.beginPath(); ctx.roundRect(bx, y - ph, bw, ph, ph / 2); ctx.fill();
    ctx.fillStyle = "#fff"; ctx.textBaseline = "middle"; ctx.textAlign = "left";
    ctx.fillText(text, bx + px, y - ph / 2 + 1 * k);
    ctx.restore();
    return bw;
  }

  private drawLabels(f: BAFrame, inPicture: boolean) {
    const { rect } = this, k = Math.max(0.5, this.scale);
    const before = "BEFORE", after = this.o.labels === "look" ? (this.o.lookName || "After").toUpperCase() : "AFTER";
    const pad = 28 * k, y = rect.y + rect.h - pad;
    if (this.o.mode === "flip" || this.o.mode === "toggle") {
      // Flip / Toggle / full frames: one centred label for what's on screen
      if (f.before > 0.5) this.pill(before, rect.x + rect.w / 2, y, "center", (f.before - 0.5) * 2);
      else this.pill(after, rect.x + rect.w / 2, y, "center", (0.5 - f.before) * 2);
      return;
    }
    // Labels in the bottom corners, fading out as the line comes near them
    const fadeW = 90 * k, lx = this.lineX(f.split, y - 23 * k);
    const est = (s: string) => s.length * 18 * k + 36 * k;
    const bRight = rect.x + pad + est(before), aLeft = rect.x + rect.w - pad - est(after);
    const aB = !inPicture && f.split > 0.5 ? 1 : !inPicture ? 0 : clamp01((lx - bRight) / fadeW);
    const aA = !inPicture && f.split < 0.5 ? 1 : !inPicture ? 0 : clamp01((aLeft - lx) / fadeW);
    this.pill(before, rect.x + pad, y, "left", aB);
    this.pill(after, rect.x + rect.w - pad, y, "right", aA);
  }

  /** The current output as I420 (BT.709, limited range). */
  toI420(out = new Uint8Array((this.w * this.h * 3) / 2)) {
    const px = this.ctx.getImageData(0, 0, this.w, this.h).data;
    rgbaTopDownToI420(px, this.w, this.h, out);
    return out;
  }

  dispose() { this.gl.gl.getExtension("WEBGL_lose_context")?.loseContext(); }
}

/** RGBA (top-down rows, as a 2D canvas returns them) → planar I420, BT.709 limited range. */
export function rgbaTopDownToI420(src: Uint8ClampedArray | Uint8Array, w: number, h: number, out: Uint8Array) {
  const ySize = w * h, cw = w >> 1, uOff = ySize, vOff = ySize + (ySize >> 2);
  const YR = 11966, YG = 40254, YB = 4064, UR = -6596, UG = -22189, UB = 28785, VR = 28785, VG = -26145, VB = -2640;
  for (let y = 0; y < h; y += 2) {
    const r0 = y * w * 4, r1 = r0 + w * 4, o0 = y * w, o1 = o0 + w, co = (y >> 1) * cw;
    for (let x = 0; x < w; x += 2) {
      let sr = 0, sg = 0, sb = 0;
      for (let k = 0; k < 4; k++) {
        const i = (k < 2 ? r0 : r1) + (x + (k & 1)) * 4;
        const r = src[i], g = src[i + 1], b = src[i + 2];
        out[(k < 2 ? o0 : o1) + x + (k & 1)] = ((YR * r + YG * g + YB * b + 32768) >> 16) + 16;
        sr += r; sg += g; sb += b;
      }
      out[uOff + co + (x >> 1)] = ((UR * sr + UG * sg + UB * sb + 131072) >> 18) + 128;
      out[vOff + co + (x >> 1)] = ((VR * sr + VG * sg + VB * sb + 131072) >> 18) + 128;
    }
  }
}

const BT709 = { primaries: "bt709", transfer: "bt709", matrix: "bt709", fullRange: false } as const;

export interface BAExportCommon {
  opts: BAOptions;
  lut: Float32Array; lutSize: number;
  /** Headroom LUT (bakeHeadLut) for light-leak exposure above source white. */
  headLut?: Float32Array | null;
  /** Texture state (grain, halation …) as the editor uses it, without crop/device. */
  state: Omit<RenderState, "crop" | "device" | "outScale">;
  /** The photo's own crop for a source of w×h. */
  cropFor: (w: number, h: number) => [number, number, number, number];
  previewWidth: number;
  onProgress?: (f: number) => void;
}

export interface BAResult { blob: Blob; ext: "mp4" | "webm"; w: number; h: number; notice?: string }

/** H.264 MP4 where possible, else VP9 WebM, at the quality preset chosen for video export (Standard by default). */
export async function pickCodec(mb: typeof import("mediabunny"), w: number, h: number, fps = 30) {
  const q = loadVideoChoice().quality;
  let bitrate = videoBitrate(w, h, fps, q, "avc");
  if (await mb.canEncodeVideo("avc", { width: w, height: h, bitrate })) return { codec: "avc" as const, ext: "mp4" as const, bitrate, format: new mb.Mp4OutputFormat({ fastStart: "in-memory" }) };
  bitrate = videoBitrate(w, h, fps, q, "vp9");
  if (await mb.canEncodeVideo("vp9", { width: w, height: h, bitrate })) return { codec: "vp9" as const, ext: "webm" as const, bitrate, format: new mb.WebMOutputFormat() };
  throw new Error("This browser can't encode video; try Chrome, Edge or Safari 17+.");
}

const hasWebCodecs = () => typeof VideoEncoder !== "undefined" && typeof VideoDecoder !== "undefined" && typeof VideoFrame !== "undefined";

/** A clip as a before/after video: frame-accurate, the source's own timing and sound. */
export async function exportBeforeAfterVideo(src: Blob, x: BAExportCommon): Promise<BAResult> {
  if (!hasWebCodecs()) throw new Error("Before/after video needs WebCodecs: try Chrome, Edge or Safari 17+.");
  const mb = await import("mediabunny");
  const input = new mb.Input({ source: new mb.BlobSource(src), formats: mb.ALL_FORMATS });
  try {
    const track = await input.getPrimaryVideoTrack();
    if (!track) throw new Error("This file has no video track.");
    if (!(await track.canDecode())) throw new Error("This browser can't decode this clip; try an H.264 MP4.");
    const dw = track.displayWidth, dh = track.displayHeight;
    const t0 = await track.getFirstTimestamp().catch(() => 0);
    const dur = Math.max(0.04, (await track.computeDuration()) - t0);
    const comp = new BAComposer(x.opts, dw, dh, x.cropFor(dw, dh));
    const { codec, ext, bitrate, format } = await pickCodec(mb, comp.w, comp.h);
    const target = new mb.BufferTarget();
    const output = new mb.Output({ format, target });
    const audioTrack = await input.getPrimaryAudioTrack();
    const audioCodecs = format.getSupportedAudioCodecs();
    const audioCodec = audioTrack ? await mb.getFirstEncodableAudioCodec(ext === "mp4" ? ["aac", ...audioCodecs] : ["opus", ...audioCodecs]) : null;
    const r = comp.gl, gl = r.gl;
    r.setLut(x.lut, x.lutSize, x.headLut ? { data: x.headLut, size: x.lutSize } : null);
    const outScale = dw / (x.previewWidth || dw);
    let direct = true, frameIndex = 0;
    const staging = document.createElement("canvas"); const sctx = staging.getContext("2d")!;
    const yuv = new Uint8Array((comp.w * comp.h * 3) / 2);
    try {
      const conversion = await mb.Conversion.init({
        input, output, tracks: "primary",
        video: {
          codec, bitrate, forceTranscode: true, allowTransformationMetadata: false,
          processedWidth: comp.w, processedHeight: comp.h,
          process: (sample) => {
            const sw = sample.displayWidth, sh = sample.displayHeight;
            let uploaded = false;
            if (direct) {
              const frame = sample.toVideoFrame();
              try { r.setImage(frame, sw, sh); uploaded = gl.getError() === gl.NO_ERROR; } catch { uploaded = false; }
              finally { frame.close(); }
              if (!uploaded) direct = false;
            }
            if (!uploaded) {
              if (staging.width !== sw || staging.height !== sh) { staging.width = sw; staging.height = sh; }
              sample.draw(sctx, 0, 0, sw, sh);
              r.setImage(staging, sw, sh);
            }
            comp.draw({ ...x.state, clipSeed: x.state.clipSeed ?? x.state.seed ?? 0, seed: (x.state.seed ?? 0) + frameIndex++, outScale }, sample.timestamp - t0, dur);
            comp.toI420(yuv);
            return new mb.VideoSample(yuv, { format: "I420", codedWidth: comp.w, codedHeight: comp.h, timestamp: sample.timestamp, duration: sample.duration, colorSpace: BT709 });
          },
        },
        audio: audioTrack ? (audioCodec ? { codec: audioCodec, bitrate: 160_000 } : { discard: true }) : undefined,
      });
      if (!conversion.isValid) throw new Error("This clip can't be converted in this browser.");
      conversion.onProgress = p => x.onProgress?.(Math.min(0.999, p));
      await conversion.execute();
      const buf = target.buffer;
      if (!buf) throw new Error("The video couldn't be written.");
      x.onProgress?.(1);
      const notice = audioTrack && !audioCodec ? "Saved without sound: this browser can't encode audio for this format." : undefined;
      return { blob: new Blob([buf], { type: format.mimeType }), ext, w: comp.w, h: comp.h, notice };
    } finally { comp.dispose(); }
  } finally { input.dispose?.(); }
}

/** A photo as a short looping before/after video (30 fps). */
export async function exportBeforeAfterPhoto(img: ImageBitmap, x: BAExportCommon): Promise<BAResult> {
  if (typeof VideoEncoder === "undefined") throw new Error("Before/after video needs WebCodecs: try Chrome, Edge or Safari 17+.");
  const mb = await import("mediabunny");
  const comp = new BAComposer(x.opts, img.width, img.height, x.cropFor(img.width, img.height));
  try {
    const { codec, ext, bitrate, format } = await pickCodec(mb, comp.w, comp.h);
    const target = new mb.BufferTarget();
    const output = new mb.Output({ format, target });
    const fps = 30;
    const source = new mb.VideoSampleSource({ codec, bitrate, keyFrameInterval: 1 });
    output.addVideoTrack(source, { frameRate: fps });
    await output.start();
    const r = comp.gl;
    r.setImage(img); r.setLut(x.lut, x.lutSize, x.headLut ? { data: x.headLut, size: x.lutSize } : null);
    const outScale = img.width / (x.previewWidth || img.width);
    const dur = Math.min(8, Math.max(4, x.opts.photoSeconds || 5));
    const n = Math.round(dur * fps);
    for (let i = 0; i < n; i++) {
      // still photo: keep the grain still too, so only the line moves
      comp.draw({ ...x.state, outScale }, i / fps, dur);
      const sample = new mb.VideoSample(comp.toI420(), { format: "I420", codedWidth: comp.w, codedHeight: comp.h, timestamp: i / fps, duration: 1 / fps, colorSpace: BT709 });
      await source.add(sample);
      sample.close();
      x.onProgress?.(Math.min(0.99, (i + 1) / n));
    }
    source.close();
    await output.finalize();
    const buf = target.buffer;
    if (!buf) throw new Error("The video couldn't be written.");
    x.onProgress?.(1);
    return { blob: new Blob([buf], { type: format.mimeType }), ext, w: comp.w, h: comp.h };
  } finally { comp.dispose(); }
}

/** A still: the split at 50% (with line and labels), or the two side by side. */
export async function exportBeforeAfterStill(img: ImageBitmap, x: BAExportCommon, layout: "split" | "side"): Promise<Blob> {
  const opts: BAOptions = { ...x.opts, mode: "split" };
  if (layout === "split") {
    const comp = new BAComposer(opts, img.width, img.height, x.cropFor(img.width, img.height));
    try {
      comp.gl.setImage(img); comp.gl.setLut(x.lut, x.lutSize, x.headLut ? { data: x.headLut, size: x.lutSize } : null);
      comp.draw({ ...x.state, outScale: img.width / (x.previewWidth || img.width) }, 0, 1);
      return await toJpeg(comp.out);
    } finally { comp.dispose(); }
  }
  // Side by side: two full frames, original left, look right, on one canvas
  const c0 = x.cropFor(img.width, img.height);
  const cw = img.width * c0[2], ch = img.height * c0[3];
  const s = Math.min(1, 1920 / Math.max(cw, ch));
  const pw = Math.round((cw * s) / 2) * 2, ph = Math.round((ch * s) / 2) * 2;
  const vertical = cw > ch; // landscape frames stack, portrait frames sit side by side
  const gap = Math.round(Math.min(pw, ph) * 0.012);
  const out = document.createElement("canvas");
  out.width = vertical ? pw : pw * 2 + gap; out.height = vertical ? ph * 2 + gap : ph;
  const ctx = out.getContext("2d")!;
  ctx.fillStyle = "#0b0b0c"; ctx.fillRect(0, 0, out.width, out.height);
  const glc = document.createElement("canvas"); const r = new LabRenderer(glc);
  try {
    r.setImage(img); r.setLut(x.lut, x.lutSize, x.headLut ? { data: x.headLut, size: x.lutSize } : null);
    const outScale = (img.width / (x.previewWidth || img.width)) * s;
    for (const [i, b] of [[0, 1], [1, 0]] as const) {
      r.render({ ...x.state, crop: c0, device: null, outScale, before: b }, pw, ph);
      ctx.drawImage(glc, vertical ? 0 : i * (pw + gap), vertical ? i * (ph + gap) : 0, pw, ph);
    }
    if (opts.labels !== "none") {
      const k = Math.min(pw, ph) / 1080;
      ctx.font = `600 ${Math.round(26 * k)}px Inter, "Helvetica Neue", Arial, sans-serif`;
      ctx.fillStyle = "#fff"; ctx.shadowColor = "rgba(0,0,0,.6)"; ctx.shadowBlur = 8 * k;
      const after = opts.labels === "look" ? (opts.lookName || "After").toUpperCase() : "AFTER";
      ctx.fillText("BEFORE", 28 * k, 52 * k);
      ctx.fillText(after, (vertical ? 0 : pw + gap) + 28 * k, (vertical ? ph + gap : 0) + 52 * k);
    }
    return await toJpeg(out);
  } finally { r.gl.getExtension("WEBGL_lose_context")?.loseContext(); }
}

const toJpeg = (c: HTMLCanvasElement) => new Promise<Blob>((res, rej) => c.toBlob(b => (b ? res(b) : rej(new Error("The image couldn't be encoded."))), "image/jpeg", 0.92));
