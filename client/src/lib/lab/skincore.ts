/**
 * Adaptive skin, the pure colour maths (no pipeline imports, so the colour
 * transform can use the skin line). See skin.ts for the whole story.
 */
import type { LabParams, Vec3 } from "./pipeline";

/** OkLab hue of the vectorscope skin line (the YIQ I-axis), in degrees. */
export const SKIN_LINE_HUE = 55.5;
/** Centre of the skin detector (measured skin sits a little redder than the line on average). */
const DETECT_HUE = 45;

export const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const smooth = (e0: number, e1: number, x: number) => { const t = clamp01((x - e0) / (e1 - e0)); return t * t * (3 - 2 * t); };
const toLin = (c: number) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
const toSrgb = (c: number) => { const v = Math.max(0, c); return v <= 0.0031308 ? 12.92 * v : 1.055 * Math.pow(v, 1 / 2.4) - 0.055; };
export const wrap = (d: number) => ((d % 360) + 540) % 360 - 180;
export const DEG = Math.PI / 180;

/** Display sRGB (0..1) -> OkLab [L, a, b]. */
export function oklab(c: Vec3): Vec3 {
  const r = toLin(c[0]), g = toLin(c[1]), b = toLin(c[2]);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
}
/** OkLab -> display sRGB, clamped to 0..1. */
export function fromOklab(o: Vec3): Vec3 {
  const l = (o[0] + 0.3963377774 * o[1] + 0.2158037573 * o[2]) ** 3;
  const m = (o[0] - 0.1055613458 * o[1] - 0.0638541728 * o[2]) ** 3;
  const s = (o[0] - 0.0894841775 * o[1] - 1.291485548 * o[2]) ** 3;
  return [
    clamp01(toSrgb(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s)),
    clamp01(toSrgb(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s)),
    clamp01(toSrgb(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s)),
  ];
}

export interface SkinSettings {
  /** 0..1 how much source skin colour comes back inside the mask. */
  protect: number;
  /** 0..1 how hard skin-like hues are pulled onto the skin line (LUT). */
  line: number;
  /** 0..1 how wide a band of hues counts as skin. */
  range: number;
  /** -1..1 the target: rosier (−) or more golden (+) than the line. */
  warmth: number;
  /** 0..1 auto balance strength. */
  auto: number;
  /** 0..1 deep skin detail: how far the look's extra darkening of dark skin is undone. */
  deep: number;
}
export const skinSettings = (p: Partial<LabParams>): SkinSettings => ({
  protect: clamp01(p.skinProtect ?? 0), line: clamp01(p.skinLine ?? 0), range: clamp01(p.skinRange ?? 0.5),
  warmth: Math.max(-1, Math.min(1, p.skinWarmth ?? 0)), auto: clamp01(p.skinAuto ?? 0),
  deep: clamp01(p.skinDeep ?? 0),
});

/** Width (degrees) of the skin hue band for a Hue range setting. */
export const hueSigma = (range: number) => 18 + 24 * range;
/** Target hue (OkLab degrees) for a Warmth setting. */
export const targetHue = (warmth: number) => SKIN_LINE_HUE + 9 * warmth;

/**
 * Part 1, the skin line. Display sRGB in and out; runs at the very end of the
 * colour transform, so it acts on what the look made of the skin.
 */
export function skinLine(o: Vec3, s: Pick<SkinSettings, "line" | "range" | "warmth">): Vec3 {
  if (s.line <= 0) return o;
  const [L, a, b] = oklab(o);
  const C = Math.hypot(a, b);
  if (C < 0.012) return o;
  const h = Math.atan2(b, a) / DEG;
  const d = wrap(h - targetHue(s.warmth));
  const g = Math.exp(-((d / hueSigma(s.range)) ** 2));
  // Greys (no colour) and the darkest / brightest tones are left alone
  const w = g * smooth(0.012, 0.035, C) * smooth(0.08, 0.22, L) * (1 - smooth(0.93, 0.995, L));
  if (w < 1e-4) return o;
  // Hue: a monotone squeeze toward the target (never folds, so the LUT stays smooth)
  const nh = (h - 0.75 * s.line * w * d) * DEG;
  // Chroma: anything above a believable skin colourfulness is compressed; very
  // vivid colours (signs, paint) are spared, they can't be skin
  const CAP = 0.1;
  let nC = C;
  if (C > CAP) nC = CAP + (C - CAP) * (1 - 0.65 * s.line * w * (1 - smooth(0.2, 0.3, C)));
  return fromOklab([L, nC * Math.cos(nh), nC * Math.sin(nh)]);
}

/**
 * Per-pixel skin likelihood (0..1) of an OkLab colour from the source: hue near
 * the skin cluster (falling off faster toward yellow, where wood, sand and warm
 * walls sit), colourfulness relative to lightness in the range skin of every
 * tone occupies (dark skin is less chromatic in absolute terms, not relative to
 * its lightness), and not near black or white.
 */
export function skinLikelihood(lab: Vec3, range = 0.5): number {
  const [L, a, b] = lab;
  const C = Math.hypot(a, b), r = C / Math.max(L, 1e-3);
  const d = wrap(Math.atan2(b, a) / DEG - DETECT_HUE);
  const sd = d > 0 ? 14 + 12 * range : 22 + 16 * range;
  return Math.exp(-((d / sd) ** 2)) * smooth(0.02, 0.045, r) * (1 - smooth(0.16, 0.24, r)) * smooth(0.006, 0.015, C)
    * smooth(0.1, 0.25, L) * (1 - smooth(0.94, 0.995, L));
}
/** The per-pixel gate applied to the blurred mask, so the mask never spills off skin. */
export const skinGate = (lik: number) => smooth(0.03, 0.3, lik);
/** Blurred density -> mask strength. */
export const MASK_GAIN = 1.4;

/**
 * Part 2, protect, for one pixel (OkLab in and out). The look's lightness stays;
 * hue and colourfulness move toward the source by k. The look can lower skin
 * colour (a muted look keeps most of its restraint: at most 1.5× the look's own
 * chroma comes back) and black-and-white stays black-and-white.
 */
export function protectLab(look: Vec3, src: Vec3, k: number): Vec3 {
  if (k <= 0) return look;
  const Cl = Math.hypot(look[1], look[2]), Cs = Math.hypot(src[1], src[2]);
  const t = Cs > 1e-5 ? Math.min(Cs, 1.5 * Cl) / Cs : 0;
  return [look[0], look[1] + (src[1] * t - look[1]) * k, look[2] + (src[2] * t - look[2]) * k];
}
export function rotateLab(c: Vec3, deg: number): Vec3 {
  if (!deg) return c;
  const t = deg * DEG, co = Math.cos(t), si = Math.sin(t);
  return [c[0], c[1] * co - c[2] * si, c[1] * si + c[2] * co];
}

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

/**
 * Part 4, deep skin detail. Many contrasty looks darken dark skin far more than
 * light skin: their toe sits where deep skin lives, so a face at OkLab L 0.4
 * can lose a third of its lightness while a face at 0.7 loses a tenth, and
 * the features run together. The look's own darkening of a typically lit face
 * is the reference: deepSkinRef measures the look's lightness ratio (look /
 * neutral source) on skin colours the neutral development puts at DEEP_REF_L
 * (capped at 1, so skin is never made brighter than the source). Inside the
 * skin mask, skin darker than that has its lightness pulled toward the same
 * ratio of its own source lightness, by the slider amount, fading in below
 * DEEP_TOP: deep skin keeps its tonal separation and the look's relation
 * between light and dark faces, while blacks, hair, clothes and backgrounds
 * (outside the mask) keep the look's full contrast, and lit light skin is left
 * alone. Only lightness moves: hue and colourfulness stay what the look made
 * of the skin (scaling them with the lift pushed the olive cast some looks
 * give dark tones into deep faces). Per pixel and mask-driven, so like Protect it can't be part
 * of a .cube: it depends on where the faces are.
 */
export const DEEP_REF_L = [0.58, 0.66, 0.74];
/** Skin lighter than DEEP_TOP (source OkLab L) is left alone; the lift is full below DEEP_FULL. */
const DEEP_TOP = 0.62, DEEP_FULL = 0.38;
const refCache = new WeakMap<Float32Array, WeakMap<Float32Array, number>>();
/** The look's lightness ratio on lit skin (see above), from the look LUT and the neutral source LUT (same inputs). */
export function deepSkinRef(look: { data: Float32Array; size: number }, src: { data: Float32Array; size: number }): number {
  let byLook = refCache.get(look.data);
  const hit = byLook?.get(src.data);
  if (hit !== undefined) return hit;
  let sum = 0, n = 0;
  for (const L0 of DEEP_REF_L) for (const [h, C] of [[42, 0.07], [55, 0.065], [65, 0.06]]) {
    const base = fromOklab([L0, C * Math.cos(h * DEG), C * Math.sin(h * DEG)]).map(toLin) as Vec3;
    // The source code the neutral development puts at L0 (bisect an exposure scale)
    let lo = -4, hi = 3, code: Vec3 = [0, 0, 0], Ls = 0;
    for (let it = 0; it < 22; it++) {
      const m = (lo + hi) / 2, f = Math.pow(2, m);
      code = base.map(v => toSrgb(v * f)) as Vec3;
      Ls = oklab(sampleLut(src.data, src.size, code))[0];
      if (Ls < L0) lo = m; else hi = m;
    }
    if (Math.abs(Ls - L0) > 0.02 || Math.max(...code) > 0.995) continue;
    sum += oklab(sampleLut(look.data, look.size, code))[0] / Ls; n++;
  }
  const ref = n ? Math.min(1, Math.max(0.4, sum / n)) : 1;
  if (!byLook) refCache.set(look.data, (byLook = new WeakMap()));
  byLook.set(src.data, ref);
  return ref;
}
/** Deep skin lift for one pixel: `look` OkLab after the look, `Ls` the neutral source lightness, k = amount × mask. */
export function deepLiftLab(look: Vec3, Ls: number, k: number, ref: number): Vec3 {
  if (k <= 0) return look;
  const T = ref * Ls;
  if (T <= look[0]) return look;
  return [look[0] + (T - look[0]) * k * (1 - smooth(DEEP_FULL, DEEP_TOP, Ls)), look[1], look[2]];
}

/** What the renderer needs for protect, auto balance and the mask overlay. */
export interface SkinRender {
  protect: number;
  /** Auto balance rotation inside the mask, degrees. */
  balance: number;
  range: number;
  /** Deep skin detail amount (0 = off). */
  deep: number;
  /** Show the mask as an overlay (Develop only, never exported). */
  show?: boolean;
  lut: Float32Array;
  lutSize: number;
}
// ---------- GLSL (mirrors the functions above) ----------

export const SKIN_GLSL = `
vec3 skOklab(vec3 c) {
  vec3 x = mix(c / 12.92, pow((max(c, 0.0) + 0.055) / 1.055, vec3(2.4)), step(0.04045, c));
  vec3 lms = vec3(dot(x, vec3(0.4122214708, 0.5363325363, 0.0514459929)), dot(x, vec3(0.2119034982, 0.6806995451, 0.1073969566)), dot(x, vec3(0.0883024619, 0.2817188376, 0.6299787005)));
  lms = pow(max(lms, 0.0), vec3(1.0 / 3.0));
  return vec3(dot(lms, vec3(0.2104542553, 0.793617785, -0.0040720468)), dot(lms, vec3(1.9779984951, -2.428592205, 0.4505937099)), dot(lms, vec3(0.0259040371, 0.7827717662, -0.808675766)));
}
vec3 skFromOklab(vec3 o) {
  vec3 lms = vec3(o.x + 0.3963377774 * o.y + 0.2158037573 * o.z, o.x - 0.1055613458 * o.y - 0.0638541728 * o.z, o.x - 0.0894841775 * o.y - 1.291485548 * o.z);
  lms = lms * lms * lms;
  vec3 x = vec3(dot(lms, vec3(4.0767416621, -3.3077115913, 0.2309699292)), dot(lms, vec3(-1.2684380046, 2.6097574011, -0.3413193965)), dot(lms, vec3(-0.0041960863, -0.7034186147, 1.707614701)));
  x = max(x, 0.0);
  return clamp(mix(x * 12.92, 1.055 * pow(x, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, x)), 0.0, 1.0);
}
float skSmooth(float a, float b, float x) { float t = clamp((x - a) / (b - a), 0.0, 1.0); return t * t * (3.0 - 2.0 * t); }
float skinLik(vec3 lab, float range) {
  float C = length(lab.yz), r = C / max(lab.x, 1e-3);
  float d = mod(degrees(atan(lab.z, lab.y)) - ${DETECT_HUE.toFixed(1)} + 540.0, 360.0) - 180.0;
  float sd = d > 0.0 ? 14.0 + 12.0 * range : 22.0 + 16.0 * range;
  return exp(-(d / sd) * (d / sd)) * skSmooth(0.02, 0.045, r) * (1.0 - skSmooth(0.16, 0.24, r)) * skSmooth(0.006, 0.015, C)
    * skSmooth(0.1, 0.25, lab.x) * (1.0 - skSmooth(0.94, 0.995, lab.x));
}
vec3 skDeep(vec3 lk, float Ls, float k, float ref) {
  float T = ref * Ls;
  if (k <= 0.0 || T <= lk.x) return lk;
  return vec3(lk.x + (T - lk.x) * k * (1.0 - skSmooth(${DEEP_FULL.toFixed(2)}, ${DEEP_TOP.toFixed(2)}, Ls)), lk.yz);
}
vec3 srcLut(vec3 c) {
  vec3 coord = clamp(c, 0.0, 1.0) * ((uSrcLutSize - 1.0) / uSrcLutSize) + 0.5 / uSrcLutSize;
  return texture(uSrcLut, coord).rgb;
}
`;
