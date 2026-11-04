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
  onProgress?: (fraction: number) => void;
  signal?: AbortSignal;
}

export interface VideoExportResult {
  blob: Blob;
  ext: "mp4" | "webm";
  /** Set when something was left out or may look different, e.g. HDR source, audio the browser can't encode. */
  notice?: string;
  /** Colour tags read from the source clip (frame-accurate path only). */
  source?: { primaries?: string | null; transfer?: string | null; matrix?: string | null; hdr: boolean };
}

const hasWebCodecs = () =>
  typeof VideoEncoder !== "undefined" && typeof VideoDecoder !== "undefined" && typeof VideoFrame !== "undefined";

/** Bitrate scaled by pixel count: ~12 Mbps at 1080p, never below 2 Mbps. */
const bitrateFor = (w: number, h: number) => Math.max(2_000_000, Math.round(12_000_000 * (w * h) / (1920 * 1080)));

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
  const scale = Math.min(1, (o.maxEdge ?? 1920) / Math.max(cw, ch));
  const w = Math.max(2, Math.round(cw * scale / 2) * 2), h = Math.max(2, Math.round(ch * scale / 2) * 2);
  const bitrate = bitrateFor(w, h);

  // MP4 + H.264 plays everywhere (iPhone Photos, Instagram); WebM + VP9 where H.264 can't be encoded
  const avc = await mb.canEncodeVideo("avc", { width: w, height: h, bitrate });
  const vp9 = !avc && await mb.canEncodeVideo("vp9", { width: w, height: h, bitrate });
  if (!avc && !vp9) return null;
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
      hdr ? HDR_VIDEO_NOTE : null,
      audioTrack && !audioCodec ? "This browser can't encode audio for this format, so the video was saved without sound." : null,
    ].filter(Boolean);
    return { blob: new Blob([buf], { type: format.mimeType }), ext, notice: notes.join(" ") || undefined, source: { primaries: cs.primaries, transfer: cs.transfer, matrix: cs.matrix, hdr } };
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
  const scale = Math.min(1, (o.maxEdge ?? 1920) / Math.max(cw, ch));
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

    const rec = new MediaRecorder(stream, { mimeType: fmt.mime, videoBitsPerSecond: 12_000_000 });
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
