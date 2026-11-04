/**
 * Reel: short clips joined into one film. Every frame of every clip is decoded,
 * drawn through the Lab renderer (look + texture, or untouched), and encoded
 * into one MP4/WebM with continuous timestamps. Consecutive clips can overlap
 * with a short crossfade. Audio: each clip's sound in order, plus an optional
 * track of the user's own mixed underneath and trimmed to the reel.
 */
import { LabRenderer, cropFor, type RenderState } from "./renderer";
import { identityLut } from "./pipeline";
import { rgbaToI420Bt709 } from "./video";
import { textureState } from "./texture";

export interface ReelOptions {
  clips: Blob[];
  /** Length to keep from each clip (seconds); defaults to the whole file. */
  lengths?: number[];
  /** Look baked into the frames; omit for an ungraded reel (graded later in Develop). */
  lut?: Float32Array; lutSize?: number;
  state?: Omit<RenderState, "outScale" | "device" | "crop">;
  /** Output shape: 9:16 for Reels/TikTok, or the first clip's own shape. */
  aspect: "9:16" | "source";
  maxEdge?: number;
  fps?: number;
  /** Frames of overlap between clips (0 = hard cut). */
  crossfade?: number;
  /** The user's own audio, mixed under the clips' sound. */
  music?: Blob | null;
  onProgress?: (f: number) => void;
  signal?: AbortSignal;
}

export interface ReelResult { blob: Blob; ext: "mp4" | "webm"; duration: number; frames: number; notice?: string }

const BT709 = { primaries: "bt709", transfer: "bt709", matrix: "bt709", fullRange: false } as const;
const SR = 48000;

export async function makeReel(o: ReelOptions): Promise<ReelResult> {
  if (!o.clips.length) throw new Error("Record a clip first.");
  if (typeof VideoEncoder === "undefined") throw new Error("This browser can't build reels. Try Chrome, Edge or Safari 17+.");
  const mb = await import("mediabunny");
  const fps = o.fps ?? 30, frameDur = 1 / fps;
  const xf = Math.max(0, Math.round(o.crossfade ?? 0));

  // Open every clip, read sizes and durations up front
  const inputs = o.clips.map(c => new mb.Input({ source: new mb.BlobSource(c), formats: mb.ALL_FORMATS }));
  const vtracks = await Promise.all(inputs.map(i => i.getPrimaryVideoTrack()));
  if (vtracks.some(t => !t)) throw new Error("One of the clips has no picture.");
  for (const t of vtracks) if (!(await t!.canDecode())) throw new Error("This browser can't read back one of the clips to build the reel. Try Chrome or Safari.");
  const durs = await Promise.all(inputs.map(i => i.computeDuration()));
  const first = vtracks[0]!;
  const dw = first.displayWidth, dh = first.displayHeight;
  const crop = cropFor(o.aspect === "9:16" ? 9 / 16 : null, dw, dh);
  const cw = dw * crop[2], ch = dh * crop[3];
  const scale = Math.min(1, (o.maxEdge ?? 1920) / Math.max(cw, ch));
  const w = Math.max(2, Math.round(cw * scale / 2) * 2), h = Math.max(2, Math.round(ch * scale / 2) * 2);
  const bitrate = Math.max(2_000_000, Math.round(12_000_000 * (w * h) / (1920 * 1080)));

  const avc = await mb.canEncodeVideo("avc", { width: w, height: h, bitrate });
  const vp9 = !avc && await mb.canEncodeVideo("vp9", { width: w, height: h, bitrate });
  if (!avc && !vp9) throw new Error("This browser can't encode video.");
  const ext: "mp4" | "webm" = avc ? "mp4" : "webm";
  const format = avc ? new mb.Mp4OutputFormat({ fastStart: "in-memory" }) : new mb.WebMOutputFormat();
  const target = new mb.BufferTarget();
  const output = new mb.Output({ format, target });
  const videoSource = new mb.VideoSampleSource({ codec: avc ? "avc" : "vp9", bitrate, keyFrameInterval: 2 });
  output.addVideoTrack(videoSource, { frameRate: fps });

  // Audio: lay every clip's sound end to end (overlapping like the picture), then mix the music under it
  const audioCodec = await mb.getFirstEncodableAudioCodec(ext === "mp4" ? ["aac", "opus"] : ["opus"]);
  const clipFrames = durs.map((d, k) => Math.max(1, Math.round(Math.min(d, o.lengths?.[k] ?? d) * fps)));
  const starts: number[] = []; let acc = 0;
  clipFrames.forEach((n, k) => { starts.push(acc); acc += n - (k < clipFrames.length - 1 ? Math.min(xf, n - 1) : 0); });
  const totalFrames = acc;
  const totalSec = totalFrames / fps;
  let mix: Float32Array[] | null = null;
  const notes: string[] = [];
  if (audioCodec) {
    const L = new Float32Array(Math.ceil(totalSec * SR)), R = new Float32Array(L.length);
    let any = false;
    for (let k = 0; k < inputs.length; k++) {
      const at = await inputs[k].getPrimaryAudioTrack();
      if (!at || !(await at.canDecode())) continue;
      const sink = new mb.AudioBufferSink(at);
      const off = Math.round((starts[k] / fps) * SR), limit = Math.round((clipFrames[k] / fps) * SR);
      for await (const { buffer, timestamp } of sink.buffers()) {
        const s0 = Math.round(timestamp * SR);
        const ch0 = buffer.getChannelData(0), ch1 = buffer.numberOfChannels > 1 ? buffer.getChannelData(1) : ch0;
        const ratio = buffer.sampleRate / SR;
        const n = Math.floor(buffer.length / ratio);
        for (let i = 0; i < n; i++) {
          const local = s0 + i; if (local < 0 || local >= limit) continue;
          const j = off + local; if (j >= L.length) break;
          const si = Math.min(buffer.length - 1, Math.floor(i * ratio));
          L[j] += ch0[si]; R[j] += ch1[si];
        }
        any = true;
      }
    }
    if (o.music) {
      try {
        const ctx = new OfflineAudioContext(2, Math.max(1, L.length), SR);
        const buf = await ctx.decodeAudioData(await o.music.arrayBuffer());
        const g = any ? 0.55 : 0.9;
        const m0 = buf.getChannelData(0), m1 = buf.numberOfChannels > 1 ? buf.getChannelData(1) : m0;
        const ratio = buf.sampleRate / SR;
        for (let j = 0; j < L.length; j++) {
          const si = Math.floor(j * ratio); if (si >= buf.length) break;
          // gentle fade-out over the last half second
          const fade = Math.min(1, (L.length - j) / (SR * 0.5));
          L[j] += m0[si] * g * fade; R[j] += m1[si] * g * fade;
        }
        any = true;
      } catch { notes.push("The music file couldn't be read, so the reel uses the clips' own sound."); }
    }
    if (any) {
      for (let j = 0; j < L.length; j++) { L[j] = Math.max(-1, Math.min(1, L[j])); R[j] = Math.max(-1, Math.min(1, R[j])); }
      mix = [L, R];
    }
  } else notes.push("This browser can't encode audio here, so the reel is silent.");
  const audioSource = mix && audioCodec ? new mb.AudioBufferSource({ codec: audioCodec, bitrate: 160_000 }) : null;
  if (audioSource) output.addAudioTrack(audioSource);

  const canvas = document.createElement("canvas");
  const r = new LabRenderer(canvas);
  const gl = r.gl;
  if (o.lut && o.lutSize) r.setLut(o.lut, o.lutSize);
  else r.setLut(identityLut(17), 17);
  const state: Omit<RenderState, "outScale" | "device" | "crop"> = o.state ?? { ...textureState({}, { off: true }), seed: 0 };
  const staging = document.createElement("canvas"); const sctx = staging.getContext("2d")!;
  const rgba = new Uint8Array(w * h * 4), yuv = new Uint8Array(w * h * 3 / 2);
  let written = 0;
  // Frames held back so the last few of one clip can be blended with the first few of the next
  let tail: Uint8Array[] = [];

  const encode = async (px: Uint8Array) => {
    rgbaToI420Bt709(px, w, h, yuv);
    const sample = new mb.VideoSample(yuv, { format: "I420", codedWidth: w, codedHeight: h, timestamp: written * frameDur, duration: frameDur, colorSpace: BT709 });
    await videoSource.add(sample);
    sample.close();
    written++;
    o.onProgress?.(Math.min(0.99, written / totalFrames));
  };

  try {
    await output.start();
    if (audioSource && mix) {
      // Feed audio in one-second buffers
      for (let s = 0; s < mix[0].length; s += SR) {
        const n = Math.min(SR, mix[0].length - s);
        const b = new AudioBuffer({ length: n, numberOfChannels: 2, sampleRate: SR });
        b.copyToChannel(mix[0].subarray(s, s + n), 0); b.copyToChannel(mix[1].subarray(s, s + n), 1);
        await audioSource.add(b);
      }
      audioSource.close();
    }
    for (let k = 0; k < inputs.length; k++) {
      if (o.signal?.aborted) throw new DOMException("Reel cancelled", "AbortError");
      const track = vtracks[k]!;
      const tw = track.displayWidth, th = track.displayHeight;
      const cr = cropFor(o.aspect === "9:16" ? 9 / 16 : w / h, tw, th);
      const sink = new mb.VideoSampleSink(track);
      const want = clipFrames[k];
      const overlapIn = k > 0 ? tail.length : 0;
      const overlapOut = k < inputs.length - 1 ? Math.min(xf, want - 1) : 0;
      let f = 0;
      // Resample to a constant frame rate: take the latest decoded frame at each output time
      const it = sink.samples();
      let ended = false, t0: number | null = null;
      const nextSample = async () => { const n = await it.next(); if (n.done) { ended = true; return null; } return n.value; };
      let cur = await nextSample(); let nxt = cur ? await nextSample() : null;
      if (cur) t0 = cur.timestamp;
      while (f < want && cur) {
        const tOut = (t0 ?? 0) + f * frameDur;
        while (nxt && nxt.timestamp <= tOut + 1e-6) { cur.close(); cur = nxt; nxt = ended ? null : await nextSample(); }
        // draw
        const sw = cur.displayWidth, sh = cur.displayHeight;
        if (staging.width !== sw || staging.height !== sh) { staging.width = sw; staging.height = sh; }
        cur.draw(sctx, 0, 0, sw, sh);
        r.setImage(staging, sw, sh);
        r.render({ ...state, seed: (state.seed ?? 0) + written + f, crop: cr, device: null, outScale: 1 }, w, h);
        gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, rgba);
        const px = new Uint8Array(rgba);
        if (f < overlapIn) {
          // crossfade with the held-back end of the previous clip
          const a = (f + 1) / (overlapIn + 1), prev = tail[f];
          for (let i = 0; i < px.length; i++) px[i] = Math.round(prev[i] * (1 - a) + px[i] * a);
          await encode(px);
        } else if (f >= want - overlapOut) {
          tail.push(px); // held for the next clip's crossfade
        } else await encode(px);
        f++;
      }
      cur?.close(); nxt?.close();
      await it.return?.(undefined); // release frames the sink decoded ahead
      if (k > 0) tail = tail.slice(overlapIn);
      // the next clip's crossfade consumes the frames just held back
      if (k === inputs.length - 1) { for (const px of tail) await encode(px); tail = []; }
    }
    videoSource.close();
    await output.finalize();
  } catch (e) {
    await output.cancel().catch(() => {});
    throw e;
  } finally {
    gl.getExtension("WEBGL_lose_context")?.loseContext();
    inputs.forEach(i => i.dispose?.());
  }
  const buf = target.buffer;
  if (!buf) throw new Error("The reel couldn't be written.");
  o.onProgress?.(1);
  return { blob: new Blob([buf], { type: format.mimeType }), ext, duration: written / fps, frames: written, notice: notes.join(" ") || undefined };
}
