/**
 * Video in Kinora Lab: the clip plays through the same LUT + texture shader as
 * photos, and export records that graded canvas (plus the clip's audio) with
 * MediaRecorder. Export runs in real time: a 30-second clip takes ~30 seconds.
 */

import { LabRenderer, type RenderState } from "./renderer";

export const isVideo = (blob: Blob) => blob.type.startsWith("video/");

/** Best recording format this browser supports, preferring MP4 (H.264) so files open everywhere. */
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
  state: Omit<RenderState, "outScale" | "device">;
  cropFor: (w: number, h: number) => [number, number, number, number];
  previewWidth: number; // source width the texture settings were tuned at
  maxEdge?: number;
  onProgress?: (fraction: number) => void;
  signal?: AbortSignal;
}

export async function exportVideo(o: VideoExportOptions): Promise<{ blob: Blob; ext: string }> {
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
    r.setLut(o.lut, o.lutSize);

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
  return { blob: new Blob(chunks, { type: fmt.mime.split(";")[0] }), ext: fmt.ext };
}
