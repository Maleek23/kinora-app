/**
 * Reel: short clips joined into one film. Every frame of every clip is decoded,
 * drawn through the Lab renderer (look + texture, or untouched), and encoded
 * into one MP4/WebM with continuous timestamps. Consecutive clips can overlap
 * with a short crossfade, an optional fast-cut opening montage is built from
 * the best-exposed, most varied moments, and dates/captions are drawn into the
 * frames. Audio: each clip's sound at its own volume, in order, with an
 * optional track of the user's own mixed underneath (faded in and out).
 */
import { LabRenderer, cropFor, type RenderState } from "./renderer";
import { identityLut } from "./pipeline";
import { rgbaToI420Bt709 } from "./video";
import { textureState } from "./texture";

export type ReelTextStyle = "grotesk" | "mono" | "serif";
export interface ReelText { date?: string; caption?: string }

export interface ReelOptions {
  clips: Blob[];
  /** Length to keep from each clip (seconds); defaults to the whole file. */
  lengths?: number[];
  /** Each clip's sound level, 0–1 (0 = muted). Defaults to 1. */
  volumes?: number[];
  /** Look baked into the frames; omit for an ungraded reel (graded later in Develop). */
  lut?: Float32Array; lutSize?: number;
  /** Headroom LUT (bakeHeadLut, same size as `lut`) so strong light leaks roll off on the film's shoulder. */
  headLut?: Float32Array | null;
  state?: Omit<RenderState, "outScale" | "device" | "crop">;
  /** Output shape: 9:16 for Reels/TikTok, or the first clip's own shape. */
  aspect: "9:16" | "source";
  maxEdge?: number;
  fps?: number;
  /** Frames of overlap between clips (0 = hard cut). */
  crossfade?: number;
  /** A 3–4 s fast-cut opening made from short slices of the clips. */
  montage?: boolean;
  /** Date and caption drawn over each clip. */
  texts?: ReelText[];
  /** A title over the opening (the montage, or the first seconds). */
  title?: string;
  textStyle?: ReelTextStyle;
  textShadow?: boolean;
  /** The user's own audio, mixed under the clips' sound. */
  music?: Blob | null;
  /** Drawn over each decoded frame before the look: seconds into the clip, and which clip (Low-light clips template). */
  before?: (ctx: CanvasRenderingContext2D, w: number, h: number, t: number, clip: number) => void;
  onProgress?: (f: number) => void;
  signal?: AbortSignal;
}

export interface ReelResult { blob: Blob; ext: "mp4" | "webm"; duration: number; frames: number; montageFrames: number; notice?: string }

const BT709 = { primaries: "bt709", transfer: "bt709", matrix: "bt709", fullRange: false } as const;
const SR = 48000;
const SLICE = 12;        // frames per montage slice
const FADE = 8;          // text fade in/out, frames

type Mb = typeof import("mediabunny");
type VTrack = NonNullable<Awaited<ReturnType<InstanceType<Mb["Input"]>["getPrimaryVideoTrack"]>>>;

/** One drawn text layer: RGBA rows (bottom-up, like the frames) and the rows it covers. */
interface Overlay { from: number; to: number; px: Uint8ClampedArray; y0: number; y1: number }

const FONTS: Record<ReelTextStyle, { caption: (s: number) => string; date: (s: number) => string; upper: boolean }> = {
  grotesk: { caption: s => `500 ${s}px "Space Grotesk", system-ui, sans-serif`, date: s => `400 ${s}px "JetBrains Mono", ui-monospace, monospace`, upper: false },
  mono: { caption: s => `400 ${s}px "JetBrains Mono", ui-monospace, monospace`, date: s => `400 ${s}px "JetBrains Mono", ui-monospace, monospace`, upper: true },
  serif: { caption: s => `italic 400 ${s}px Georgia, "Times New Roman", serif`, date: s => `400 ${s}px Georgia, "Times New Roman", serif`, upper: false },
};

/** Draw text into a frame-sized layer. Returns null when there's nothing to draw. */
function drawLayer(w: number, h: number, style: ReelTextStyle, shadow: boolean, parts: { date?: string; caption?: string; title?: string }): Omit<Overlay, "from" | "to"> | null {
  if (!parts.date && !parts.caption && !parts.title) return null;
  const c = document.createElement("canvas"); c.width = w; c.height = h;
  const g = c.getContext("2d")!;
  const f = FONTS[style];
  const mx = Math.round(w * 0.07), bottom = Math.round(h * 0.1); // safe margins (clear of app chrome)
  g.fillStyle = "rgba(255,255,255,0.94)";
  if (shadow) { g.shadowColor = "rgba(0,0,0,0.55)"; g.shadowBlur = Math.max(2, h * 0.006); g.shadowOffsetY = Math.max(1, h * 0.0015); }
  const fit = (t: string, size: number, font: (s: number) => string) => {
    let s = size; g.font = font(s);
    while (s > 9 && g.measureText(t).width > w - 2 * mx) { s -= 1; g.font = font(s); }
    return s;
  };
  const tx = (t: string) => (f.upper ? t.toUpperCase() : t);
  let y = h - bottom;
  if (parts.caption) {
    const t = tx(parts.caption); const s = fit(t, Math.max(13, Math.round(h * 0.03)), f.caption);
    g.textAlign = "center"; g.textBaseline = "alphabetic"; g.fillText(t, w / 2, y); y -= s * 1.6;
  }
  if (parts.date) {
    const t = tx(parts.date); fit(t, Math.max(11, Math.round(h * 0.019)), f.date);
    g.textAlign = "left"; g.textBaseline = "top"; g.fillText(t, mx, Math.round(h * 0.06));
  }
  if (parts.title) {
    const t = tx(parts.title); fit(t, Math.max(16, Math.round(h * 0.045)), f.caption);
    g.textAlign = "center"; g.textBaseline = "middle"; g.fillText(t, w / 2, Math.round(h * 0.62));
  }
  const img = g.getImageData(0, 0, w, h).data;
  // flip to bottom-up rows and find the rows that have anything in them
  const px = new Uint8ClampedArray(img.length); const row = w * 4;
  let y0 = h, y1 = -1;
  for (let r = 0; r < h; r++) {
    const src = (h - 1 - r) * row, line = img.subarray(src, src + row);
    px.set(line, r * row);
    for (let i = 3; i < row; i += 4) if (line[i]) { if (r < y0) y0 = r; if (r > y1) y1 = r; break; }
  }
  return y1 < 0 ? null : { px, y0, y1: y1 + 1 };
}

/** Mean colour of a sample, for scoring montage slices. */
function sampleStats(s: { draw: (c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number) => void }, g: CanvasRenderingContext2D) {
  g.clearRect(0, 0, 16, 16); s.draw(g, 0, 0, 16, 16);
  const d = g.getImageData(0, 0, 16, 16).data;
  let r = 0, gg = 0, b = 0, logY = 0;
  for (let i = 0; i < d.length; i += 4) {
    r += d[i]; gg += d[i + 1]; b += d[i + 2];
    const y = (0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]) / 255;
    logY += Math.log2(Math.max(1e-3, Math.pow(y, 2.2)));
  }
  const n = d.length / 4;
  return { rgb: [r / n, gg / n, b / n] as const, stops: logY / n - Math.log2(0.18) };
}

export async function makeReel(o: ReelOptions): Promise<ReelResult> {
  if (!o.clips.length) throw new Error("Record a clip first.");
  if (typeof VideoEncoder === "undefined") throw new Error("This browser can't build reels. Try Chrome, Edge or Safari 17+.");
  const mb = await import("mediabunny");
  const fps = o.fps ?? 30, frameDur = 1 / fps;
  const xf = Math.max(0, Math.round(o.crossfade ?? 0));

  // Open every clip, read sizes and durations up front
  const inputs = o.clips.map(c => new mb.Input({ source: new mb.BlobSource(c), formats: mb.ALL_FORMATS }));
  const vtracks = (await Promise.all(inputs.map(i => i.getPrimaryVideoTrack()))) as (VTrack | null)[];
  if (vtracks.some(t => !t)) throw new Error("One of the clips has no picture.");
  for (const t of vtracks) if (!(await t!.canDecode())) throw new Error("This browser can't read back one of the clips to build the reel. Try Chrome or Safari.");
  const durs = await Promise.all(inputs.map(i => i.computeDuration()));
  const firsts = await Promise.all(vtracks.map(t => t!.getFirstTimestamp().catch(() => 0)));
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

  const clipFrames = durs.map((d, k) => Math.max(1, Math.round(Math.min(d, o.lengths?.[k] ?? d) * fps)));

  // ---- opening montage: pick short slices that are well exposed and look different from each other
  type Slice = { k: number; at: number };
  let slices: Slice[] = [];
  if (o.montage) {
    const st = document.createElement("canvas"); st.width = st.height = 16;
    const sg = st.getContext("2d", { willReadFrequently: true })!;
    const cands: (Slice & { rgb: readonly number[]; stops: number })[] = [];
    const per = Math.max(3, Math.ceil(20 / o.clips.length));
    for (let k = 0; k < inputs.length; k++) {
      const span = clipFrames[k] - SLICE; if (span < 0) continue;
      const sink = new mb.VideoSampleSink(vtracks[k]!);
      const n = Math.min(per, Math.max(1, Math.floor(span / 6) + 1));
      for (let j = 0; j < n; j++) {
        const at = n === 1 ? span / 2 : (span * j) / (n - 1); // frame offset in the clip
        const s = await sink.getSample(firsts[k] + (at + SLICE / 2) * frameDur);
        if (!s) continue;
        try { cands.push({ k, at: Math.round(at), ...sampleStats(s, sg) }); } finally { s.close(); }
      }
    }
    // keep about half the candidates, so the pick is a real choice
    const want = Math.min(10, cands.length, Math.max(6, Math.round(cands.length / 2)));
    if (want >= 3) {
      const exposure = (c: typeof cands[number]) => 1 - Math.min(1, Math.abs(c.stops) / 3);
      const picked: typeof cands = [];
      while (picked.length < want) {
        let best = -1, bestScore = -Infinity;
        cands.forEach((c, i) => {
          if (picked.includes(c)) return;
          const variety = picked.length ? Math.min(...picked.map(p => Math.hypot(p.rgb[0] - c.rgb[0], p.rgb[1] - c.rgb[1], p.rgb[2] - c.rgb[2]))) / 120 : 1;
          const sameClip = picked.length && picked[picked.length - 1].k === c.k ? 0.15 : 0;
          const score = 0.6 * exposure(c) + Math.min(1, variety) - sameClip;
          if (score > bestScore) { bestScore = score; best = i; }
        });
        picked.push(cands[best]);
      }
      // play in the order they were shot
      slices = picked.sort((a, b) => a.k - b.k || a.at - b.at).map(({ k, at }) => ({ k, at }));
    }
  }
  const montageFrames = slices.length * SLICE;

  // Timeline of the main sequence
  const starts: number[] = []; let acc = montageFrames;
  clipFrames.forEach((n, k) => { starts.push(acc); acc += n - (k < clipFrames.length - 1 ? Math.min(xf, n - 1) : 0); });
  const totalFrames = acc;
  const totalSec = totalFrames / fps;

  // ---- audio: clips' own sound at their volumes, in place; the user's music underneath
  const audioCodec = await mb.getFirstEncodableAudioCodec(ext === "mp4" ? ["aac", "opus"] : ["opus"]);
  let mix: Float32Array[] | null = null;
  const notes: string[] = [];
  if (audioCodec) {
    const L = new Float32Array(Math.ceil(totalSec * SR)), R = new Float32Array(L.length);
    let any = false;
    for (let k = 0; k < inputs.length; k++) {
      const vol = Math.max(0, Math.min(1, o.volumes?.[k] ?? 1));
      if (vol === 0) continue;
      const at = await inputs[k].getPrimaryAudioTrack();
      if (!at || !(await at.canDecode())) continue;
      const sink = new mb.AudioBufferSink(at);
      const off = Math.round((starts[k] / fps) * SR), limit = Math.round((clipFrames[k] / fps) * SR);
      const fade = Math.round(SR * 0.01); // 10 ms at each end so cuts don't click
      for await (const { buffer, timestamp } of sink.buffers()) {
        const s0 = Math.round((timestamp - firsts[k]) * SR);
        const ch0 = buffer.getChannelData(0), ch1 = buffer.numberOfChannels > 1 ? buffer.getChannelData(1) : ch0;
        const ratio = buffer.sampleRate / SR;
        const n = Math.floor(buffer.length / ratio);
        for (let i = 0; i < n; i++) {
          const local = s0 + i; if (local < 0 || local >= limit) continue;
          const j = off + local; if (j >= L.length) break;
          const si = Math.min(buffer.length - 1, Math.floor(i * ratio));
          const env = vol * Math.min(1, local / fade, (limit - local) / fade);
          L[j] += ch0[si] * env; R[j] += ch1[si] * env;
        }
        any = true;
      }
    }
    if (o.music) {
      try {
        const ctx = new OfflineAudioContext(2, Math.max(1, L.length), SR);
        const buf = await ctx.decodeAudioData(await o.music.arrayBuffer());
        const g = any ? 0.6 : 0.9; // a steady level under the clips, no ducking
        const m0 = buf.getChannelData(0), m1 = buf.numberOfChannels > 1 ? buf.getChannelData(1) : m0;
        const ratio = buf.sampleRate / SR;
        const fin = SR * 1, fout = SR * 1.5;
        for (let j = 0; j < L.length; j++) {
          const si = Math.floor(j * ratio); if (si >= buf.length) break;
          const fade = Math.min(1, j / fin, (L.length - j) / fout);
          L[j] += m0[si] * g * fade; R[j] += m1[si] * g * fade;
        }
        any = true;
      } catch { notes.push("The music file couldn't be read, so the reel uses the clips' own sound."); }
    }
    if (any) {
      // bring a mix that peaks over full scale down as a whole rather than clipping it
      let peak = 0; for (let j = 0; j < L.length; j++) peak = Math.max(peak, Math.abs(L[j]), Math.abs(R[j]));
      const k = peak > 0.98 ? 0.98 / peak : 1;
      if (k < 1) for (let j = 0; j < L.length; j++) { L[j] *= k; R[j] *= k; }
      mix = [L, R];
    }
  } else notes.push("This browser can't encode audio here, so the reel is silent.");
  const audioSource = mix && audioCodec ? new mb.AudioBufferSource({ codec: audioCodec, bitrate: 160_000 }) : null;
  if (audioSource) output.addAudioTrack(audioSource);

  // ---- text layers, drawn once and blended into the frames they cover
  const style = o.textStyle ?? "grotesk", shadow = o.textShadow ?? true;
  const overlays: Overlay[] = [];
  if (o.title || o.texts?.some(t => t.date || t.caption)) {
    try { await Promise.all(['500 20px "Space Grotesk"', '400 20px "JetBrains Mono"'].map(f => document.fonts?.load(f))); } catch { /* fall back to system fonts */ }
    o.texts?.forEach((t, k) => {
      if (k >= clipFrames.length) return;
      const l = drawLayer(w, h, style, shadow, { date: t.date, caption: t.caption });
      if (l) overlays.push({ ...l, from: starts[k], to: starts[k] + clipFrames[k] });
    });
    if (o.title) {
      const l = drawLayer(w, h, style, shadow, { title: o.title });
      const from = 0, to = montageFrames ? montageFrames : Math.min(totalFrames, Math.round(3 * fps));
      if (l) overlays.push({ ...l, from, to });
    }
  }
  const applyText = (px: Uint8Array, frame: number) => {
    for (const ov of overlays) {
      if (frame < ov.from || frame >= ov.to) continue;
      const len = ov.to - ov.from, fl = Math.min(FADE, Math.floor(len / 3));
      const a0 = Math.min(1, (frame - ov.from + 1) / (fl + 1), (ov.to - frame) / (fl + 1));
      const s = ov.px, e = ov.y1 * w * 4;
      for (let i = ov.y0 * w * 4; i < e; i += 4) {
        const a = s[i + 3]; if (!a) continue;
        const k = (a / 255) * a0, ik = 1 - k;
        px[i] = px[i] * ik + s[i] * k; px[i + 1] = px[i + 1] * ik + s[i + 1] * k; px[i + 2] = px[i + 2] * ik + s[i + 2] * k;
      }
    }
  };

  const canvas = document.createElement("canvas");
  const r = new LabRenderer(canvas);
  const gl = r.gl;
  if (o.lut && o.lutSize) r.setLut(o.lut, o.lutSize, o.headLut ? { data: o.headLut, size: o.lutSize } : null);
  else r.setLut(identityLut(17), 17, null);
  const state: Omit<RenderState, "outScale" | "device" | "crop"> = o.state ?? { ...textureState({}, { off: true }), seed: 0 };
  const staging = document.createElement("canvas"); const sctx = staging.getContext("2d")!;
  const rgba = new Uint8Array(w * h * 4), yuv = new Uint8Array(w * h * 3 / 2);
  let written = 0;
  // Frames held back so the last few of one clip can be blended with the first few of the next
  let tail: Uint8Array[] = [];

  const encode = async (px: Uint8Array) => {
    if (overlays.length) applyText(px, written);
    rgbaToI420Bt709(px, w, h, yuv);
    const sample = new mb.VideoSample(yuv, { format: "I420", codedWidth: w, codedHeight: h, timestamp: written * frameDur, duration: frameDur, colorSpace: BT709 });
    await videoSource.add(sample);
    sample.close();
    written++;
    o.onProgress?.(Math.min(0.99, written / totalFrames));
  };

  /** Render `want` frames of clip k at a constant rate, starting `from` frames in. */
  async function renderRange(k: number, from: number, want: number, onFrame: (px: Uint8Array, f: number) => Promise<void>) {
    const track = vtracks[k]!;
    const tw = track.displayWidth, th = track.displayHeight;
    const cr = cropFor(o.aspect === "9:16" ? 9 / 16 : w / h, tw, th);
    const sink = new mb.VideoSampleSink(track);
    const t0 = firsts[k] + from * frameDur;
    const it = sink.samples(t0, t0 + (want + 1) * frameDur);
    let ended = false;
    const nextSample = async () => { const n = await it.next(); if (n.done) { ended = true; return null; } return n.value; };
    let cur = await nextSample(); let nxt = cur ? await nextSample() : null;
    let f = 0;
    try {
      // take the latest decoded frame at each output time
      while (f < want && cur) {
        if (o.signal?.aborted) throw new DOMException("Reel cancelled", "AbortError");
        const tOut = t0 + f * frameDur;
        while (nxt && nxt.timestamp <= tOut + 1e-6) { cur.close(); cur = nxt; nxt = ended ? null : await nextSample(); }
        const sw = cur.displayWidth, sh = cur.displayHeight;
        if (staging.width !== sw || staging.height !== sh) { staging.width = sw; staging.height = sh; }
        cur.draw(sctx, 0, 0, sw, sh);
        o.before?.(sctx, sw, sh, (from + f) * frameDur, k);
        r.setImage(staging, sw, sh);
        r.render({ ...state, clipSeed: state.clipSeed ?? state.seed ?? 0, seed: (state.seed ?? 0) + written + f, crop: cr, device: null, outScale: 1 }, w, h);
        gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, rgba);
        await onFrame(new Uint8Array(rgba), f);
        f++;
      }
      // a clip that ends early holds its last frame so the timeline stays exact
      while (f < want) { await onFrame(new Uint8Array(rgba), f); f++; }
    } finally {
      cur?.close(); nxt?.close();
      await it.return?.(undefined); // release frames the sink decoded ahead
    }
  }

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
    for (const s of slices) {
      if (o.signal?.aborted) throw new DOMException("Reel cancelled", "AbortError");
      await renderRange(s.k, s.at, SLICE, px => encode(px));
    }
    for (let k = 0; k < inputs.length; k++) {
      if (o.signal?.aborted) throw new DOMException("Reel cancelled", "AbortError");
      const want = clipFrames[k];
      const overlapIn = k > 0 ? tail.length : 0;
      const overlapOut = k < inputs.length - 1 ? Math.min(xf, want - 1) : 0;
      const held: Uint8Array[] = [];
      await renderRange(k, 0, want, async (px, f) => {
        if (f < overlapIn) {
          // crossfade with the held-back end of the previous clip
          const a = (f + 1) / (overlapIn + 1), prev = tail[f];
          for (let i = 0; i < px.length; i++) px[i] = Math.round(prev[i] * (1 - a) + px[i] * a);
          await encode(px);
        } else if (f >= want - overlapOut) held.push(px); // for the next clip's crossfade
        else await encode(px);
      });
      tail = held;
    }
    for (const px of tail) await encode(px);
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
  return { blob: new Blob([buf], { type: format.mimeType }), ext, duration: written / fps, frames: written, montageFrames, notice: notes.join(" ") || undefined };
}
