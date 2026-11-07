/**
 * Video in Kinora Lab: the clip plays through the same LUT + texture shader as
 * photos, and export records that graded canvas (plus the clip's audio) with
 * MediaRecorder. Export runs in real time: a 30-second clip takes ~30 seconds.
 */

import { LabRenderer, type RenderState } from "./renderer";

export const isVideo = (blob: Blob) => blob.type.startsWith("video/");

/** Best MediaRecorder format (fallback path), preferring MP4 (H.264) so files open everywhere. */
export function recorderFormat(): { mime: string; ext: "mp4" | "webm" } | null {
  if (typeof MediaRecorder === "undefined") return null;
  for (const [mime, ext] of [
    ["video/mp4;codecs=avc1.640028,mp4a.40.2", "mp4"], ["video/mp4", "mp4"],
    ["video/webm;codecs=vp9,opus", "webm"], ["video/webm", "webm"],
  ] as const) if (MediaRecorder.isTypeSupported(mime)) return { mime, ext };
  return null;
}

/** Call `cb` once per decoded video frame (falls back to animation frames). */
export function onEachFrame(video: HTMLVideoElement, cb: () => void): () => void {
  let stop = false, handle = 0;
  type RVFC = HTMLVideoElement & { requestVideoFrameCallback?: (f: () => void) => number; cancelVideoFrameCallback?: (h: number) => void };
  const v = video as RVFC;
  if (v.requestVideoFrameCallback) {
    const tick = () => { if (stop) return; cb(); handle = v.requestVideoFrameCallback!(tick); };
    handle = v.requestVideoFrameCallback(tick);
    return () => { stop = true; v.cancelVideoFrameCallback?.(handle); };
  }
  const tick = () => { if (stop) return; cb(); handle = requestAnimationFrame(tick); };
  handle = requestAnimationFrame(tick);
  return () => { stop = true; cancelAnimationFrame(handle); };
}

export interface VideoExportOptions {
  src: Blob;
  lut: Float32Array; lutSize: number;
  /** Headroom LUT (bakeHeadLut) for light-leak exposure above source white. */
  headLut?: Float32Array | null;
  state: Omit<RenderState, "outScale" | "device">;
  cropFor: (w: number, h: number) => [number, number, number, number];
  previewWidth: number; // source width the texture settings were tuned at
  maxEdge?: number;
  /** Bitrate preset (default Standard). */
  quality?: VideoQuality;
  /** 10-bit colour where supported; falls back to 8-bit with a notice. */
  tenBit?: boolean;
  onProgress?: (fraction: number) => void;
  signal?: AbortSignal;
}

export interface VideoExportResult {
  blob: Blob;
  ext: "mp4" | "webm";
  /** Set when something was left out or may look different, e.g. HDR source, audio the browser can't encode. */
  notice?: string;
  /** What was written, e.g. "H.264 · 3840×2160 · 30 fps · 38 Mbps". */
  summary?: string;
  /** Colour tags read from the source clip (frame-accurate path only). */
  source?: { primaries?: string | null; transfer?: string | null; matrix?: string | null; hdr: boolean };
}

const hasWebCodecs = () =>
  typeof VideoEncoder !== "undefined" && typeof VideoDecoder !== "undefined" && typeof VideoFrame !== "undefined";

export type VideoQuality = "standard" | "high" | "master";
export type VideoCodecId = "avc" | "hevc" | "vp9" | "av1";

/** Bitrate presets, as H.264 at 1080p 30 fps; scaled by pixel count and frame rate, and down for newer codecs. */
export const VIDEO_QUALITY: Record<VideoQuality, { label: string; mbps1080: number; explain: string }> = {
  standard: { label: "Standard", mbps1080: 12, explain: "Smallest files. Fine for phones and social apps" },
  high: { label: "High", mbps1080: 24, explain: "Twice the data. Grain and fine texture hold up better" },
  master: { label: "Master", mbps1080: 50, explain: "Largest files, for editing and archiving. Grain survives re-encoding" },
};
/** HEVC, VP9 and AV1 reach the same quality with fewer bits than H.264. */
const CODEC_EFFICIENCY: Record<VideoCodecId, number> = { avc: 1, hevc: 0.65, vp9: 0.7, av1: 0.55 };

/**
 * Target bitrate: the preset's 1080p30 rate x (pixels / 1080p) x (fps / 30)^0.75
 * (more frames need more bits, but not proportionally: consecutive frames are alike)
 * x codec efficiency. Never below 2 Mbps; H.264 capped at 160 Mbps (level 5.2).
 */
export function videoBitrate(w: number, h: number, fps = 30, q: VideoQuality = "standard", codec: VideoCodecId = "avc"): number {
  const f = Math.pow(Math.max(12, Math.min(fps || 30, 120)) / 30, 0.75);
  const b = VIDEO_QUALITY[q].mbps1080 * 1e6 * (w * h) / (1920 * 1080) * f * CODEC_EFFICIENCY[codec];
  return Math.round(Math.max(2_000_000, Math.min(codec === "avc" ? 160_000_000 : 200_000_000, b)));
}
/** Old name: Standard, 30 fps, H.264 (12 Mbps at 1080p). */
const bitrateFor = (w: number, h: number) => videoBitrate(w, h);

export interface VideoChoice {
  quality: VideoQuality;
  /** 10-bit colour (HEVC Main 10, AV1 or VP9 Profile 2) where this browser can encode it. */
  tenBit: boolean;
  /** "original": the clip's own size, up to 4K (4096 px long edge); "1080": 1920 px long edge. */
  size: "original" | "1080";
}
export const DEFAULT_VIDEO_CHOICE: VideoChoice = { quality: "standard", tenBit: false, size: "original" };
const VKEY = "kinora.export.video.v1";
export function loadVideoChoice(): VideoChoice {
  try { const v = JSON.parse(localStorage.getItem(VKEY) || "null"); if (v && v.quality in VIDEO_QUALITY) return { ...DEFAULT_VIDEO_CHOICE, ...v }; } catch { /* storage blocked */ }
  return { ...DEFAULT_VIDEO_CHOICE };
}
export function saveVideoChoice(c: VideoChoice) { try { localStorage.setItem(VKEY, JSON.stringify(c)); } catch { /* private mode */ } }
/** Long edge for a size choice: the clip's own up to 4K, or 1080p. */
export const maxEdgeFor = (c: VideoChoice) => (c.size === "1080" ? 1920 : 4096);

/** 10-bit encoders to try, best first, with the container each goes in. */
export async function probeTenBit(w = 3840, h = 2160, fps = 30): Promise<{ codec: VideoCodecId; full: string; ext: "mp4" | "webm"; label: string } | null> {
  if (typeof VideoEncoder === "undefined") return null;
  const big = w * h > 2_228_224; // above 2K: level 5.1
  const cands: { codec: VideoCodecId; full: string; ext: "mp4" | "webm"; label: string }[] = [
    { codec: "hevc", full: `hvc1.2.4.L${big ? 153 : 123}.B0`, ext: "mp4", label: "HEVC Main 10" },
    { codec: "av1", full: `av01.0.${big ? "13" : "08"}M.10`, ext: "mp4", label: "AV1 10-bit" },
    { codec: "vp9", full: `vp09.02.${big ? "51" : "41"}.10`, ext: "webm", label: "VP9 Profile 2 (10-bit)" },
  ];
  for (const c of cands) {
    try {
      const s = await VideoEncoder.isConfigSupported({ codec: c.full, width: w, height: h, bitrate: videoBitrate(w, h, fps, "high", c.codec), framerate: fps });
      if (s.supported) return c;
    } catch { /* not this one */ }
  }
  return null;
}

/** What the export button will produce in this browser (for the label), or null if it can't export video. */
export async function probeVideoExport(): Promise<{ ext: "mp4" | "webm"; frameAccurate: boolean } | null> {
  if (hasWebCodecs()) {
    try {
      const mb = await import("mediabunny");
      if (await mb.canEncodeVideo("avc", { width: 1920, height: 1080, bitrate: bitrateFor(1920, 1080) })) return { ext: "mp4", frameAccurate: true };
      if (await mb.canEncodeVideo("vp9", { width: 1920, height: 1080, bitrate: bitrateFor(1920, 1080) })) return { ext: "webm", frameAccurate: true };
    } catch { /* fall through to MediaRecorder */ }
  }
  const fmt = recorderFormat();
  return fmt ? { ext: fmt.ext, frameAccurate: false } : null;
}

export interface VideoColorInfo {
  /** HLG/PQ transfer or BT.2020 primaries: the browser tone-maps these to SDR before Kinora sees them. */
  hdr: boolean;
  /** Plain-words description, e.g. "HDR (HLG, BT.2020)". */
  label: string;
  primaries?: string | null; transfer?: string | null; matrix?: string | null; fullRange?: boolean | null;
}

/** Read the clip's colour tags (colr / CICP) without decoding it. Null when they can't be read. */
export async function probeVideoColor(src: Blob): Promise<VideoColorInfo | null> {
  try {
    const mb = await import("mediabunny");
    const input = new mb.Input({ source: new mb.BlobSource(src), formats: mb.ALL_FORMATS });
    try {
      const track = await input.getPrimaryVideoTrack();
      if (!track) return null;
      const cs = await track.getColorSpace();
      const tr = String(cs.transfer ?? ""), pr = String(cs.primaries ?? "");
      const hdrTransfer = tr === "hlg" || tr === "pq";
      const wide = pr === "bt2020";
      const hdr = hdrTransfer || wide || (await track.hasHighDynamicRange().catch(() => false));
      const t = tr === "hlg" ? "HLG" : tr === "pq" ? "PQ / HDR10" : null;
      const label = hdr ? `HDR (${[t, wide ? "BT.2020" : null].filter(Boolean).join(", ") || "wide gamut"})` : "SDR";
      return { hdr, label, primaries: cs.primaries, transfer: cs.transfer, matrix: cs.matrix, fullRange: cs.fullRange };
    } finally { input.dispose(); }
  } catch { return null; }
}

/** What to tell people about an HDR clip, in the editor and after export. */
export const HDR_VIDEO_NOTE =
  "This is an HDR clip (iPhone records HDR by default). Your browser converts it to standard range before Kinora grades it, so it can look darker or flatter than in Photos. For the most faithful grade, record with HDR Video off (Settings › Camera › Record Video) or export an SDR copy first.";

export async function exportVideo(o: VideoExportOptions): Promise<VideoExportResult> {
  if (hasWebCodecs() && o.tenBit) {
    const r = await exportVideoTenBit(o).catch(e => {
      if ((e as Error)?.name === "AbortError") throw e;
      console.warn("10-bit export unavailable, writing 8-bit instead:", e);
      return null;
    });
    if (r) return r;
    const r8 = await exportVideo({ ...o, tenBit: false });
    return { ...r8, notice: ["This browser couldn't write 10-bit video for this clip, so it was saved in 8-bit.", r8.notice].filter(Boolean).join(" ") };
  }
  if (hasWebCodecs()) {
    const r = await exportVideoWebCodecs(o).catch(e => {
      if ((e as Error)?.name === "AbortError") throw e;
      console.warn("Frame-accurate export unavailable, recording in real time instead:", e);
      return null;
    });
    if (r) return r;
  }
  return exportVideoRealtime(o);
}

/** Frame-accurate export: decode every frame, grade it, encode it with the source's timing. */
async function exportVideoWebCodecs(o: VideoExportOptions): Promise<VideoExportResult | null> {
  const mb = await import("mediabunny");
  const input = new mb.Input({ source: new mb.BlobSource(o.src), formats: mb.ALL_FORMATS });
  const track = await input.getPrimaryVideoTrack();
  if (!track) throw new Error("This file has no video track.");
  const cs = await track.getColorSpace().catch(() => ({} as VideoColorSpaceInit));
  // The current TS DOM types predate the "hlg"/"pq"/"bt2020" WebCodecs values, hence String()
  const hdr = ["hlg", "pq"].includes(String(cs.transfer)) || String(cs.primaries) === "bt2020";
  if (!(await track.canDecode())) return null; // e.g. HEVC on a browser without a decoder: let MediaRecorder try

  // Output size: crop on the displayed (rotated) frame, scale to maxEdge, even dimensions
  const dw = track.displayWidth, dh = track.displayHeight;
  const crop = o.cropFor(dw, dh);
  const cw = dw * crop[2], ch = dh * crop[3];
  const fps = await clipFps(track);
  let scale = Math.min(1, (o.maxEdge ?? 4096) / Math.max(cw, ch));
  let w = Math.max(2, Math.round(cw * scale / 2) * 2), h = Math.max(2, Math.round(ch * scale / 2) * 2);
  const q = o.quality ?? "standard";
  // MP4 + H.264 plays everywhere (iPhone Photos, Instagram); WebM + VP9 where H.264 can't be encoded
  let avc = await mb.canEncodeVideo("avc", { width: w, height: h, bitrate: videoBitrate(w, h, fps, q, "avc") });
  let vp9 = !avc && await mb.canEncodeVideo("vp9", { width: w, height: h, bitrate: videoBitrate(w, h, fps, q, "vp9") });
  let shrunk = false;
  if (!avc && !vp9 && Math.max(w, h) > 1920) {
    // This encoder can't do this size (some can't do 4K): fall back to 1080p
    scale = Math.min(1, 1920 / Math.max(cw, ch)); shrunk = true;
    w = Math.max(2, Math.round(cw * scale / 2) * 2); h = Math.max(2, Math.round(ch * scale / 2) * 2);
    avc = await mb.canEncodeVideo("avc", { width: w, height: h, bitrate: videoBitrate(w, h, fps, q, "avc") });
    vp9 = !avc && await mb.canEncodeVideo("vp9", { width: w, height: h, bitrate: videoBitrate(w, h, fps, q, "vp9") });
  }
  if (!avc && !vp9) return null;
  const bitrate = videoBitrate(w, h, fps, q, avc ? "avc" : "vp9");
  const ext: "mp4" | "webm" = avc ? "mp4" : "webm";
  const format = avc ? new mb.Mp4OutputFormat({ fastStart: "in-memory" }) : new mb.WebMOutputFormat();
  const target = new mb.BufferTarget();
  const output = new mb.Output({ format, target });

  // Audio: copy if the container takes the source codec, otherwise re-encode (AAC for MP4, Opus for WebM)
  const audioTrack = await input.getPrimaryAudioTrack();
  const audioCodecs = format.getSupportedAudioCodecs();
  const audioCodec = audioTrack ? await mb.getFirstEncodableAudioCodec(ext === "mp4" ? ["aac", ...audioCodecs] : ["opus", ...audioCodecs]) : null;

  const canvas = document.createElement("canvas");
  const r = new LabRenderer(canvas);
  const gl = r.gl;
  r.setLut(o.lut, o.lutSize, o.headLut ? { data: o.headLut, size: o.lutSize } : null);
  const outScale = dw / (o.previewWidth || dw);
  // Some browsers can't upload a VideoFrame to WebGL; then go through a 2D canvas once per frame
  let direct = true;
  const staging = document.createElement("canvas"); const sctx = staging.getContext("2d")!;
  let frameIndex = 0;
  const rgba = new Uint8Array(w * h * 4), yuv = new Uint8Array(w * h * 3 / 2);

  try {
    const conversion = await mb.Conversion.init({
      input, output, tracks: "primary",
      video: {
        codec: avc ? "avc" : "vp9",
        bitrate,
        forceTranscode: true,
        allowTransformationMetadata: false, // bake rotation in so crop and grade see the upright frame
        processedWidth: w, processedHeight: h,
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
          // Grain is seeded per frame so it moves like film instead of sitting on the lens
          r.render({ ...o.state, clipSeed: o.state.clipSeed ?? o.state.seed, seed: o.state.seed + frameIndex++, crop, device: null, outScale }, w, h);
          // Convert to YUV here with the BT.709 matrix (limited range) so the tags on the file
          // match the maths; encoders otherwise pick their own RGB→YUV matrix (often BT.601)
          gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, rgba);
          rgbaToI420Bt709(rgba, w, h, yuv);
          return new mb.VideoSample(yuv, {
            format: "I420", codedWidth: w, codedHeight: h,
            timestamp: sample.timestamp, duration: sample.duration,
            colorSpace: BT709,
          });
        },
      },
      audio: audioTrack ? (audioCodec ? { codec: audioCodec, bitrate: 160_000 } : { discard: true }) : undefined,
    });
    if (!conversion.isValid) return null;
    conversion.onProgress = p => o.onProgress?.(Math.min(0.999, p));
    const abort = () => { void conversion.cancel(); };
    o.signal?.addEventListener("abort", abort);
    try { await conversion.execute(); }
    catch (e) {
      if (o.signal?.aborted) throw new DOMException("Export cancelled", "AbortError");
      throw e;
    } finally { o.signal?.removeEventListener("abort", abort); }
    const buf = target.buffer;
    if (!buf) throw new Error("The video couldn't be written.");
    o.onProgress?.(1);
    const notes = [
      shrunk ? "This browser can't encode video this large, so it was saved at 1080p." : null,
      hdr ? HDR_VIDEO_NOTE : null,
      audioTrack && !audioCodec ? "This browser can't encode audio for this format, so the video was saved without sound." : null,
    ].filter(Boolean);
    return { blob: new Blob([buf], { type: format.mimeType }), ext, notice: notes.join(" ") || undefined, summary: `${avc ? "H.264" : "VP9"} · ${w}×${h} · ${Math.round(fps * 100) / 100} fps · ${Math.round(bitrate / 1e5) / 10} Mbps`, source: { primaries: cs.primaries, transfer: cs.transfer, matrix: cs.matrix, hdr } };
  } finally {
    gl.getExtension("WEBGL_lose_context")?.loseContext();
    input.dispose?.();
  }
}

/** Fallback: play the clip in real time and record the graded canvas with MediaRecorder. */
async function exportVideoRealtime(o: VideoExportOptions): Promise<VideoExportResult> {
  const fmt = recorderFormat();
  if (!fmt) throw new Error("This browser can't record video. Try Chrome, Edge or Safari 17+.");
  const url = URL.createObjectURL(o.src);
  const video = document.createElement("video");
  video.src = url; video.playsInline = true; video.preload = "auto";
  await new Promise<void>((res, rej) => { video.onloadedmetadata = () => res(); video.onerror = () => rej(new Error("This video couldn't be opened.")); });

  const crop = o.cropFor(video.videoWidth, video.videoHeight);
  const cw = video.videoWidth * crop[2], ch = video.videoHeight * crop[3];
  // Real-time recording keeps to 1080p: a phone can't grade and record 4K live
  const scale = Math.min(1, Math.min(o.maxEdge ?? 1920, 1920) / Math.max(cw, ch));
  const w = Math.round(cw * scale / 2) * 2, h = Math.round(ch * scale / 2) * 2; // encoders want even sizes

  const canvas = document.createElement("canvas");
  let gl: WebGL2RenderingContext | null = null;
  let audioCtx: AudioContext | null = null;
  const chunks: Blob[] = [];
  try {
    const r = new LabRenderer(canvas);
    gl = r.gl;
    r.setLut(o.lut, o.lutSize, o.headLut ? { data: o.headLut, size: o.lutSize } : null);

    // Route the clip's audio into the recording without playing it out loud
    const stream = canvas.captureStream(30);
    try {
      audioCtx = new AudioContext();
      const dest = audioCtx.createMediaStreamDestination();
      audioCtx.createMediaElementSource(video).connect(dest);
      dest.stream.getAudioTracks().forEach(t => stream.addTrack(t));
    } catch { /* clip has no audio, or the browser blocks it: record picture only */ }

    const rec = new MediaRecorder(stream, { mimeType: fmt.mime, videoBitsPerSecond: videoBitrate(w, h, 30, o.quality ?? "standard") });
    rec.ondataavailable = e => e.data.size && chunks.push(e.data);
    const done = new Promise<void>(res => { rec.onstop = () => res(); });

    const draw = () => {
      r.setImage(video, video.videoWidth, video.videoHeight);
      r.render({ ...o.state, crop, device: null, outScale: video.videoWidth / (o.previewWidth || video.videoWidth) }, w, h);
      if (video.duration) o.onProgress?.(video.currentTime / video.duration);
    };
    const stopFrames = onEachFrame(video, draw);
    video.currentTime = 0;
    await new Promise(res => (video.onseeked = res));
    draw();
    rec.start(250);
    await audioCtx?.resume();
    await video.play();

    await new Promise<void>((res, rej) => {
      video.onended = () => res();
      o.signal?.addEventListener("abort", () => { video.pause(); rej(new DOMException("Export cancelled", "AbortError")); });
    }).finally(() => { stopFrames(); if (rec.state !== "inactive") rec.stop(); });
    await done;
  } finally {
    // Release everything even when decoding, recording or the user aborts
    video.pause();
    audioCtx?.close().catch(() => {});
    gl?.getExtension("WEBGL_lose_context")?.loseContext();
    URL.revokeObjectURL(url);
  }
  o.onProgress?.(1);
  // Label the file by what the recorder actually produced, not what was asked for
  const type = (chunks[0]?.type || fmt.mime).split(";")[0];
  return { blob: new Blob(chunks, { type }), ext: type.includes("webm") ? "webm" : "mp4" };
}

const BT709 = { primaries: "bt709", transfer: "bt709", matrix: "bt709", fullRange: false } as const;

/**
 * RGBA (bottom-up rows, as WebGL readPixels returns them) → planar I420 using
 * BT.709 coefficients, limited range (Y 16–235, Cb/Cr 16–240). Chroma is the
 * average of each 2×2 block. Width and height must be even.
 */
export function rgbaToI420Bt709(src: Uint8Array, w: number, h: number, out: Uint8Array) {
  const ySize = w * h, cw = w >> 1, uOff = ySize, vOff = ySize + (ySize >> 2);
  // Fixed-point (×65536) BT.709 limited-range coefficients
  const YR = 11966, YG = 40254, YB = 4064;                 // 0.1826, 0.6142, 0.0620
  const UR = -6596, UG = -22189, UB = 28785;               // -0.1006, -0.3386, 0.4392
  const VR = 28785, VG = -26145, VB = -2640;               // 0.4392, -0.3989, -0.0403
  for (let y = 0; y < h; y += 2) {
    const r0 = (h - 1 - y) * w * 4, r1 = (h - 2 - y) * w * 4; // flip: GL rows are bottom-up
    const o0 = y * w, o1 = o0 + w, co = (y >> 1) * cw;
    for (let x = 0; x < w; x += 2) {
      let sr = 0, sg = 0, sb = 0;
      for (let k = 0; k < 4; k++) {
        const i = (k < 2 ? r0 : r1) + (x + (k & 1)) * 4;
        const r = src[i], g = src[i + 1], b = src[i + 2];
        out[(k < 2 ? o0 : o1) + x + (k & 1)] = ((YR * r + YG * g + YB * b + 32768) >> 16) + 16;
        sr += r; sg += g; sb += b;
      }
      // sums of four samples: divide by 4 (>>2) inside the fixed-point shift
      out[uOff + co + (x >> 1)] = ((UR * sr + UG * sg + UB * sb + 131072) >> 18) + 128;
      out[vOff + co + (x >> 1)] = ((VR * sr + VG * sg + VB * sb + 131072) >> 18) + 128;
    }
  }
}

/** The clip's frame rate (packets per second), 30 when it can't be read. */
async function clipFps(track: { computePacketStats: (n?: number) => Promise<{ averagePacketRate: number }> }): Promise<number> {
  try {
    const r = (await track.computePacketStats(120)).averagePacketRate;
    if (!(r > 1 && r < 241)) return 30;
    // Packet timing jitters: snap to the standard rate it's measuring (within 0.5%)
    const std = [23.976, 24, 25, 29.97, 30, 48, 50, 59.94, 60, 100, 119.88, 120];
    return std.find(x => Math.abs(r - x) / x < 0.005) ?? r;
  } catch { return 30; }
}

/**
 * 10-bit export: each frame is rendered in 32-bit float, converted to 10-bit
 * BT.709 YUV 4:2:0 (limited range) and encoded as HEVC Main 10 (MP4), AV1
 * 10-bit (MP4) or VP9 Profile 2 (WebM), whichever this browser can. Smoother
 * gradients than 8-bit (no banding in skies and grain-free shadows), at the
 * cost of files that fewer apps play. Null when no 10-bit encoder is available.
 */
async function exportVideoTenBit(o: VideoExportOptions): Promise<VideoExportResult | null> {
  const mb = await import("mediabunny");
  const input = new mb.Input({ source: new mb.BlobSource(o.src), formats: mb.ALL_FORMATS });
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 1;
  let r: LabRenderer | null = null;
  try {
    const track = await input.getPrimaryVideoTrack();
    if (!track) throw new Error("This file has no video track.");
    if (!(await track.canDecode())) return null;
    const cs = await track.getColorSpace().catch(() => ({} as VideoColorSpaceInit));
    const hdr = ["hlg", "pq"].includes(String(cs.transfer)) || String(cs.primaries) === "bt2020";
    const dw = track.displayWidth, dh = track.displayHeight;
    const crop = o.cropFor(dw, dh);
    const cw = dw * crop[2], ch = dh * crop[3];
    const scale = Math.min(1, (o.maxEdge ?? 4096) / Math.max(cw, ch));
    const w = Math.max(2, Math.round(cw * scale / 2) * 2), h = Math.max(2, Math.round(ch * scale / 2) * 2);
    const fps = await clipFps(track);
    const enc = await probeTenBit(w, h, fps);
    if (!enc) return null;
    const q = o.quality ?? "standard";
    const bitrate = videoBitrate(w, h, fps, q, enc.codec);
    const format = enc.ext === "mp4" ? new mb.Mp4OutputFormat({ fastStart: "in-memory" }) : new mb.WebMOutputFormat();
    const target = new mb.BufferTarget();
    const output = new mb.Output({ format, target });
    const vsrc = new mb.VideoSampleSource({ codec: enc.codec, bitrate, fullCodecString: enc.full, keyFrameInterval: 2, latencyMode: "quality" });
    output.addVideoTrack(vsrc, { frameRate: fps });

    // Audio: copy the packets when the container takes the codec, otherwise re-encode
    const at = await input.getPrimaryAudioTrack();
    let audioJob: (() => Promise<void>) | null = null;
    let audioDropped = false;
    if (at) {
      const ac = at.codec;
      if (ac && format.getSupportedAudioCodecs().includes(ac)) {
        const asrc = new mb.EncodedAudioPacketSource(ac);
        output.addAudioTrack(asrc);
        audioJob = async () => {
          const cfg = await at.getDecoderConfig();
          let first = true;
          for await (const pk of new mb.EncodedPacketSink(at).packets()) { await asrc.add(pk, first && cfg ? { decoderConfig: cfg } : undefined); first = false; }
          asrc.close();
        };
      } else {
        const codec = await mb.getFirstEncodableAudioCodec(enc.ext === "mp4" ? ["aac", ...format.getSupportedAudioCodecs()] : ["opus", ...format.getSupportedAudioCodecs()]);
        if (codec && (await at.canDecode())) {
          const asrc = new mb.AudioSampleSource({ codec, bitrate: 160_000 });
          output.addAudioTrack(asrc);
          audioJob = async () => { for await (const s of new mb.AudioSampleSink(at).samples()) { await asrc.add(s); s.close(); } asrc.close(); };
        } else audioDropped = true;
      }
    }
    await output.start();

    r = new LabRenderer(canvas);
    const gl = r.gl;
    r.setLut(o.lut, o.lutSize, o.headLut ? { data: o.headLut, size: o.lutSize } : null);
    const tgt = r.outputTarget(w, h, true);
    if (!tgt) return null; // no float rendering: 10-bit would only be 8-bit in disguise
    const staging = document.createElement("canvas"); const sctx = staging.getContext("2d")!;
    const BAND = 128;
    const band = new Float32Array(w * BAND * 4);
    const planes = new Uint16Array(w * h * 3 / 2);
    const duration = await track.computeDuration().catch(() => 0);
    let frameIndex = 0;
    const videoJob = async () => {
      for await (const sample of new mb.VideoSampleSink(track).samples()) {
        if (o.signal?.aborted) { sample.close(); throw new DOMException("Export cancelled", "AbortError"); }
        const sw = sample.displayWidth, sh = sample.displayHeight;
        let uploaded = false;
        if (!sample.rotation) {
          const frame = sample.toVideoFrame();
          try { r!.setImage(frame, sw, sh); uploaded = gl.getError() === gl.NO_ERROR; } catch { uploaded = false; } finally { frame.close(); }
        }
        if (!uploaded) { // rotated clips (phones) or no direct upload: draw upright first
          if (staging.width !== sw || staging.height !== sh) { staging.width = sw; staging.height = sh; }
          sample.drawWithFit(sctx, { fit: "fill" });
          r!.setImage(staging, sw, sh);
        }
        const state = { ...o.state, clipSeed: o.state.clipSeed ?? o.state.seed, seed: o.state.seed + frameIndex++, crop, device: null } as RenderState;
        r!.drawTile(state, w, h, r!.globals(state), { x: 0, y: 0, w, h }, tgt);
        gl.bindFramebuffer(gl.FRAMEBUFFER, tgt.fb);
        for (let y0 = 0; y0 < h; y0 += BAND) { // GL row y0 is picture row h - 1 - y0
          const n = Math.min(BAND, h - y0);
          gl.readPixels(0, y0, w, n, gl.RGBA, gl.FLOAT, band);
          floatToI420P10(band, w, h, h - y0 - n, n, planes);
        }
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        const vs = new mb.VideoSample(new Uint8Array(planes.buffer), { format: "I420P10", codedWidth: w, codedHeight: h, timestamp: sample.timestamp, duration: sample.duration, colorSpace: BT709 });
        if (duration > 0) o.onProgress?.(Math.min(0.999, (sample.timestamp + sample.duration) / duration));
        sample.close();
        await vsrc.add(vs);
        vs.close();
      }
      vsrc.close();
    };
    await Promise.all([videoJob(), audioJob?.()]);
    await output.finalize();
    const buf = target.buffer;
    if (!buf) throw new Error("The video couldn't be written.");
    o.onProgress?.(1);
    const notes = [hdr ? HDR_VIDEO_NOTE : null, audioDropped ? "This browser can't encode audio for this format, so the video was saved without sound." : null].filter(Boolean);
    return {
      blob: new Blob([buf], { type: format.mimeType }), ext: enc.ext, notice: notes.join(" ") || undefined,
      summary: `${enc.label} · ${w}×${h} · ${Math.round(fps * 100) / 100} fps · ${Math.round(bitrate / 1e5) / 10} Mbps`,
      source: { primaries: cs.primaries, transfer: cs.transfer, matrix: cs.matrix, hdr },
    };
  } finally {
    r?.gl.getExtension("WEBGL_lose_context")?.loseContext();
    input.dispose?.();
  }
}

/**
 * Float RGBA rows (bottom-up, as readPixels returns them; `rows` rows that are
 * picture rows y0 .. y0 + rows - 1 counted from the top) -> planar 10-bit I420,
 * BT.709, limited range (Y 64-940, Cb/Cr 64-960). y0 and rows must be even.
 */
export function floatToI420P10(src: Float32Array, w: number, h: number, y0: number, rows: number, out: Uint16Array) {
  const ySize = w * h, cw = w >> 1, uOff = ySize, vOff = ySize + (ySize >> 2);
  const cl = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
  for (let y = 0; y < rows; y += 2) {
    const pr0 = (rows - 1 - y) * w * 4, pr1 = (rows - 2 - y) * w * 4; // picture rows y0+y, y0+y+1
    const o0 = (y0 + y) * w, o1 = o0 + w, co = ((y0 + y) >> 1) * cw;
    for (let x = 0; x < w; x += 2) {
      let sb = 0, sr = 0;
      for (let k = 0; k < 4; k++) {
        const i = (k < 2 ? pr0 : pr1) + (x + (k & 1)) * 4;
        const R = cl(src[i]), G = cl(src[i + 1]), B = cl(src[i + 2]);
        const Y = 0.2126 * R + 0.7152 * G + 0.0722 * B;
        out[(k < 2 ? o0 : o1) + x + (k & 1)] = Math.round(64 + 876 * Y);
        sb += (B - Y) / 1.8556; sr += (R - Y) / 1.5748;
      }
      out[uOff + co + (x >> 1)] = Math.round(512 + 896 * sb / 4);
      out[vOff + co + (x >> 1)] = Math.round(512 + 896 * sr / 4);
    }
  }
}
