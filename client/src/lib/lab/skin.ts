/**
 * Adaptive skin: keeping faces believable under any look.
 *
 * Three tools, from the simplest (a pure colour transform that rides along in
 * every LUT) to the most adaptive (per image, needs the picture itself):
 *
 *  1. Skin line (in the LUT). Colours near the vectorscope skin line (the
 *     I-axis, OkLab hue ≈ 55°) are pulled toward it: the spread of skin hues
 *     narrows and over-saturated skin is capped. The pull is weighted by hue,
 *     chroma and lightness, so greys, skies and foliage stay exactly where the
 *     look put them. Colour only, so it bakes into .cube files, the camera-log
 *     LUTs for Resolve and the iPhone live view like the rest of the look.
 *
 *  2. Protect (in the renderer). A skin-likelihood mask is computed from the
 *     source, before the look (the photo rendered neutral, with the user's
 *     exposure and white balance): a hue / chroma / lightness model in OkLab,
 *     softened by a blurred copy so stray skin-coloured pixels don't count and
 *     gated per pixel so the mask never spills onto eyes, hair or background.
 *     Inside the mask the look keeps its lightness (its tone) and part of the
 *     source skin hue and colourfulness comes back. A LUT can't carry this:
 *     it depends on where the faces are.
 *
 *  3. Auto balance (per shot). The detected skin's average hue after the look
 *     is measured on a small copy of the photo (or a handful of video frames,
 *     pooled, so it never flickers) and the skin is turned toward the skin line
 *     by a chosen strength, inside the mask only.
 *
 * Classical colour science only, no models or downloads. The CPU functions
 * here mirror the GLSL in SKIN_GLSL so measurements match what the GPU shows.
 */
import { DEFAULT_PARAMS, bakeLut, type LabParams, type Vec3 } from "./pipeline";
import {
  MASK_GAIN, DEG, clamp01, fromOklab, oklab, protectLab, rotateLab, skinGate, skinLikelihood, skinSettings, targetHue, wrap, type SkinRender, type SkinSettings,
} from "./skincore";

export * from "./skincore";

// ---------- the neutral source rendering ----------

/**
 * Params for the "before the look" rendering the mask and protect read: the
 * user's exposure, white balance and source handling, developed neutrally,
 * with the skin line applied (so protect restores tidy source skin).
 */
export function sourceParams(p: Partial<LabParams>): LabParams {
  return {
    ...DEFAULT_PARAMS, look: "neutral", lookStrength: 1, grain: 0, halation: 0,
    exposure: p.exposure ?? 0, temperature: p.temperature ?? 0, tint: p.tint ?? 0, unbake: p.unbake ?? 0,
    sourceGain: p.sourceGain, sourceGamut: p.sourceGamut,
    skinLine: p.skinLine, skinRange: p.skinRange, skinWarmth: p.skinWarmth,
  };
}
const SRC_SIZE = 25;
const srcCache = new Map<string, Float32Array>();
/** Neutral source LUT (memoised: the renderer asks every frame). */
export function sourceLut(p: Partial<LabParams>): { data: Float32Array; size: number } {
  const sp = sourceParams(p);
  const key = JSON.stringify([sp.exposure, sp.temperature, sp.tint, sp.unbake, sp.sourceGain, sp.sourceGamut, sp.skinLine, sp.skinRange, sp.skinWarmth]);
  let data = srcCache.get(key);
  if (!data) {
    data = bakeLut(sp, null, SRC_SIZE);
    if (srcCache.size > 8) srcCache.delete(srcCache.keys().next().value!);
    srcCache.set(key, data);
  }
  return { data, size: SRC_SIZE };
}

export function skinRender(p: Partial<LabParams>, show = false): SkinRender | undefined {
  const s = skinSettings(p);
  const balance = s.auto * (p.skinAutoHue ?? 0);
  if (s.protect <= 0 && Math.abs(balance) < 0.05 && !show) return undefined;
  const { data, size } = sourceLut(p);
  return { protect: s.protect, balance, range: s.range, show, lut: data, lutSize: size };
}

// ---------- CPU mirror (measurement, tests) ----------

/** Trilinear lookup in a baked LUT (red fastest), sRGB codes in. */
export function sampleLut(lut: Float32Array, size: number, c: Vec3): Vec3 {
  const n = size - 1;
  const x = clamp01(c[0]) * n, y = clamp01(c[1]) * n, z = clamp01(c[2]) * n;
  const x0 = Math.min(n - 1, Math.floor(x)), y0 = Math.min(n - 1, Math.floor(y)), z0 = Math.min(n - 1, Math.floor(z));
  const fx = x - x0, fy = y - y0, fz = z - z0;
  const out: Vec3 = [0, 0, 0];
  for (let k = 0; k < 8; k++) {
    const dx = k & 1, dy = (k >> 1) & 1, dz = (k >> 2) & 1;
    const w = (dx ? fx : 1 - fx) * (dy ? fy : 1 - fy) * (dz ? fz : 1 - fz);
    if (!w) continue;
    const i = (((z0 + dz) * size + (y0 + dy)) * size + (x0 + dx)) * 3;
    out[0] += lut[i] * w; out[1] += lut[i + 1] * w; out[2] += lut[i + 2] * w;
  }
  return out;
}

/** Separable box blur (two passes ≈ a soft Gaussian) of a w×h float map. */
function blurMap(m: Float32Array, w: number, h: number, r: number): Float32Array {
  if (r < 1) return m;
  const tmp = new Float32Array(m.length), out = new Float32Array(m.length);
  const pass = (src: Float32Array, dst: Float32Array, horiz: boolean) => {
    const len = horiz ? w : h, lines = horiz ? h : w;
    for (let l = 0; l < lines; l++) {
      for (let i = 0; i < len; i++) {
        let s = 0, n = 0;
        for (let k = -r; k <= r; k++) { const j = i + k; if (j < 0 || j >= len) continue; s += src[horiz ? l * w + j : j * w + l]; n++; }
        dst[horiz ? l * w + i : i * w + l] = s / n;
      }
    }
  };
  pass(m, tmp, true); pass(tmp, out, false); pass(out, tmp, true); pass(tmp, out, false);
  return out;
}

export interface SkinPass {
  /** Final mask per pixel (0..1). */
  mask: Float32Array;
  /** Output after protect and balance (sRGB 0..1, 3 per pixel). */
  out: Float32Array;
}
/**
 * The renderer's skin stage on the CPU, for a small image: `px` is RGBA source
 * codes, `look` the full look LUT, `src` the neutral source LUT.
 */
export function skinPassCpu(px: Uint8ClampedArray | Uint8Array, w: number, h: number, look: { data: Float32Array; size: number },
  src: { data: Float32Array; size: number }, s: Pick<SkinSettings, "protect" | "range">, balanceDeg = 0, channels = 4): SkinPass {
  const n = w * h, lik = new Float32Array(n), srcLab: Vec3[] = new Array(n), lookOut: Vec3[] = new Array(n);
  for (let i = 0; i < n; i++) {
    const c: Vec3 = [px[i * channels] / 255, px[i * channels + 1] / 255, px[i * channels + 2] / 255];
    srcLab[i] = oklab(sampleLut(src.data, src.size, c));
    lookOut[i] = sampleLut(look.data, look.size, c);
    lik[i] = skinLikelihood(srcLab[i], s.range);
  }
  // Same footprint as the GPU: blur sigma ≈ 0.6% of the long edge
  const blurred = blurMap(lik, w, h, Math.max(1, Math.round(0.006 * Math.max(w, h) * 0.9)));
  const mask = new Float32Array(n), out = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const m = Math.min(1, blurred[i] * MASK_GAIN) * skinGate(lik[i]);
    mask[i] = m;
    let o = lookOut[i];
    if (m > 0) {
      let lab = protectLab(oklab(o), srcLab[i], s.protect * m);
      lab = rotateLab(lab, balanceDeg * m);
      o = fromOklab(lab);
    }
    out[i * 3] = o[0]; out[i * 3 + 1] = o[1]; out[i * 3 + 2] = o[2];
  }
  return { mask, out };
}

export interface SkinMeasure {
  /** Share of the frame that reads as skin (mask-weighted). */
  coverage: number;
  /** Mean OkLab hue of the skin after the look (degrees), or null if too little skin. */
  hue: number | null;
  /** Rotation (degrees) that would bring that hue onto the target, limited to ±40°. */
  offset: number;
}
/** Accumulates skin colour over one or more frames; pooled so a clip gets one value. */
export class SkinMeter {
  private a = 0; private b = 0; private wsum = 0; private n = 0;
  add(px: Uint8ClampedArray | Uint8Array, w: number, h: number, look: { data: Float32Array; size: number }, src: { data: Float32Array; size: number }, s: SkinSettings) {
    const { mask, out } = skinPassCpu(px, w, h, look, src, s, 0);
    for (let i = 0; i < w * h; i++) {
      const m = mask[i]; this.n++;
      if (m < 0.05) continue;
      const lab = oklab([out[i * 3], out[i * 3 + 1], out[i * 3 + 2]]);
      const C = Math.hypot(lab[1], lab[2]);
      if (C < 0.008) continue;
      // Unit hue vectors weighted by mask and (soft-capped) chroma: a circular mean of hue
      const wt = m * Math.min(C, 0.08);
      this.a += (lab[1] / C) * wt; this.b += (lab[2] / C) * wt; this.wsum += m;
    }
  }
  result(s: SkinSettings): SkinMeasure {
    const coverage = this.n ? this.wsum / this.n : 0;
    if (coverage < 0.004 || Math.hypot(this.a, this.b) < 1e-6) return { coverage, hue: null, offset: 0 };
    const hue = ((Math.atan2(this.b, this.a) / DEG) + 360) % 360;
    const offset = Math.max(-40, Math.min(40, wrap(targetHue(s.warmth) - hue)));
    return { coverage, hue, offset };
  }
}


/**
 * A few small frames spread across a clip, for measuring skin once per shot.
 * Seeks a separate, muted video element, so playback in the editor isn't disturbed.
 */
export async function grabVideoFrames(blob: Blob, count = 5, edge = 160): Promise<{ data: Uint8ClampedArray; width: number; height: number }[]> {
  const v = document.createElement("video");
  const url = URL.createObjectURL(blob);
  v.muted = true; v.playsInline = true; v.preload = "auto"; v.src = url;
  const once = (ev: string, ms = 4000) => new Promise<boolean>(res => {
    const t = setTimeout(() => { v.removeEventListener(ev, on); res(false); }, ms);
    const on = () => { clearTimeout(t); v.removeEventListener(ev, on); res(true); };
    v.addEventListener(ev, on);
  });
  const out: { data: Uint8ClampedArray; width: number; height: number }[] = [];
  try {
    if (v.readyState < 2 && !(await once("loadeddata", 8000))) return out;
    const d = isFinite(v.duration) && v.duration > 0 ? v.duration : 0;
    const s = Math.min(1, edge / Math.max(v.videoWidth, v.videoHeight));
    const c = document.createElement("canvas"); c.width = Math.max(1, Math.round(v.videoWidth * s)); c.height = Math.max(1, Math.round(v.videoHeight * s));
    const ctx = c.getContext("2d", { willReadFrequently: true })!;
    for (let i = 0; i < count; i++) {
      const t = d ? (d * (i + 0.5)) / count : 0;
      if (d && Math.abs(v.currentTime - t) > 0.01) { v.currentTime = t; if (!(await once("seeked"))) continue; }
      ctx.drawImage(v, 0, 0, c.width, c.height);
      out.push({ data: ctx.getImageData(0, 0, c.width, c.height).data, width: c.width, height: c.height });
      if (!d) break;
    }
  } finally {
    v.removeAttribute("src"); v.load(); URL.revokeObjectURL(url);
  }
  return out;
}
