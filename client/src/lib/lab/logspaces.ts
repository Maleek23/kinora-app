/**
 * Camera log encodings and wide gamuts, decoded to scene-linear Rec.709 so log
 * footage can go straight into Kinora's film development (transformScene).
 *
 * Constants are the manufacturers' published values:
 *  - DaVinci Intermediate + DaVinci Wide Gamut: Blackmagic "DaVinci Resolve 17
 *    Wide Gamut Intermediate" white paper.
 *  - Blackmagic Film Generation 5 + Blackmagic Wide Gamut Gen 5: Blackmagic
 *    "Blackmagic Generation 5 Color Science" white paper.
 *  - S-Log3 / S-Gamut3.Cine: Sony technical summary.
 *  - ARRI LogC3 (EI 800) / ARRI Wide Gamut 3: ARRI LogC white paper.
 */
import type { Vec3 } from "./pipeline";

type Prim = { r: [number, number]; g: [number, number]; b: [number, number]; w: [number, number] };
const D65: [number, number] = [0.3127, 0.329];
const REC709: Prim = { r: [0.64, 0.33], g: [0.3, 0.6], b: [0.15, 0.06], w: D65 };

type M3 = number[][];
const mul = (a: M3, b: M3): M3 => a.map(r => b[0].map((_, j) => r.reduce((s, v, k) => s + v * b[k][j], 0)));
const mv = (m: M3, v: Vec3): Vec3 => [0, 1, 2].map(i => m[i][0] * v[0] + m[i][1] * v[1] + m[i][2] * v[2]) as Vec3;
function inv(m: M3): M3 {
  const [a, b, c] = m[0], [d, e, f] = m[1], [g, h, i] = m[2];
  const A = e * i - f * h, B = -(d * i - f * g), C = d * h - e * g, det = a * A + b * B + c * C;
  return [[A, -(b * i - c * h), b * f - c * e], [B, a * i - c * g, -(a * f - c * d)], [C, -(a * h - b * g), a * e - b * d]].map(r => r.map(v => v / det));
}
/** RGB -> XYZ matrix for a set of primaries. */
function rgbToXyz(p: Prim): M3 {
  const xyz = ([x, y]: [number, number]) => [x / y, 1, (1 - x - y) / y];
  const P = [xyz(p.r), xyz(p.g), xyz(p.b)];
  const Pt: M3 = [[P[0][0], P[1][0], P[2][0]], [P[0][1], P[1][1], P[2][1]], [P[0][2], P[1][2], P[2][2]]];
  const S = mv(inv(Pt), xyz(p.w) as Vec3);
  return Pt.map(r => r.map((v, j) => v * S[j]));
}
const toRec709 = (p: Prim): M3 => mul(inv(rgbToXyz(REC709)), rgbToXyz(p));

/**
 * Bring out-of-gamut colours (negative Rec.709 components, common when converting
 * from camera wide gamuts) back inside by desaturating toward their own luminance
 * just enough, so saturated lights and neon keep their brightness and hue.
 */
export function fitToGamut(c: Vec3): Vec3 {
  const m = Math.min(c[0], c[1], c[2]);
  if (m >= 0) return c;
  const y = Math.max(1e-6, 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]);
  if (y <= 1e-6) return [0, 0, 0];
  const t = y / (y - m); // fraction of the way from grey to the colour that stays >= 0
  return c.map(v => y + (v - y) * t) as Vec3;
}

export interface LogSpace {
  id: string;
  name: string;
  /** Where to find it: camera / Resolve setting the footage must be in. */
  hint: string;
  decode: (code: number) => number;      // log code value (0..1) -> scene linear
  encode: (lin: number) => number;       // scene linear -> code value
  toRec709: M3;
}

// DaVinci Intermediate
const DI = { A: 0.0075, B: 7.0, C: 0.07329248, M: 10.44426855, LIN_CUT: 0.00262409, LOG_CUT: 0.02740668 };
// Blackmagic Film Gen 5
const G5 = { A: 0.08692876065491224, B: 0.005494072432257808, C: 0.5300133392291939, D: 8.283605932402494, E: 0.09246575342465753, LIN_CUT: 0.005 };
const G5_LOG_CUT = G5.D * G5.LIN_CUT + G5.E;
// ARRI LogC3, EI 800
const LC = { cut: 0.010591, a: 5.555556, b: 0.052272, c: 0.24719, d: 0.385537, e: 5.367655, f: 0.092809 };

export const LOG_SPACES: LogSpace[] = [
  {
    id: "davinci-intermediate", name: "DaVinci Wide Gamut / Intermediate",
    hint: "Resolve Color Managed (DaVinci Wide Gamut Intermediate), or a Color Space Transform node to DaVinci Wide Gamut / DaVinci Intermediate. Works for any camera.",
    decode: t => (t <= DI.LOG_CUT ? t / DI.M : Math.pow(2, t / DI.C - DI.B) - DI.A),
    encode: l => (l <= DI.LIN_CUT ? l * DI.M : (Math.log2(l + DI.A) + DI.B) * DI.C),
    toRec709: toRec709({ r: [0.8, 0.313], g: [0.1682, 0.9877], b: [0.079, -0.1155], w: D65 }),
  },
  {
    id: "bmd-film-gen5", name: "Blackmagic Film Gen 5",
    hint: "Blackmagic cameras (Pocket 4K/6K, Pyxis, URSA): BRAW decoded as Blackmagic Design Film, Gen 5, Blackmagic Wide Gamut.",
    decode: t => (t < G5_LOG_CUT ? (t - G5.E) / G5.D : Math.exp((t - G5.C) / G5.A) - G5.B),
    encode: l => (l < G5.LIN_CUT ? G5.D * l + G5.E : G5.A * Math.log(l + G5.B) + G5.C),
    toRec709: toRec709({ r: [0.7177215, 0.3171181], g: [0.228041, 0.861569], b: [0.1005841, -0.0820452], w: D65 }),
  },
  {
    id: "slog3", name: "Sony S-Log3 / S-Gamut3.Cine",
    hint: "Sony cameras shooting S-Log3 with S-Gamut3.Cine.",
    decode: t => (t >= 171.2102946929 / 1023 ? Math.pow(10, (t * 1023 - 420) / 261.5) * (0.18 + 0.01) - 0.01 : ((t * 1023 - 95) * 0.01125) / (171.2102946929 - 95)),
    encode: l => (l >= 0.01125 ? (420 + Math.log10((l + 0.01) / (0.18 + 0.01)) * 261.5) / 1023 : (l * (171.2102946929 - 95) / 0.01125 + 95) / 1023),
    toRec709: toRec709({ r: [0.766, 0.275], g: [0.225, 0.8], b: [0.089, -0.087], w: D65 }),
  },
  {
    id: "logc3", name: "ARRI LogC3 / Wide Gamut 3",
    hint: "ARRI ALEXA (pre-35) footage in LogC3 at EI 800.",
    decode: t => (t > LC.e * LC.cut + LC.f ? (Math.pow(10, (t - LC.d) / LC.c) - LC.b) / LC.a : (t - LC.f) / LC.e),
    encode: l => (l > LC.cut ? LC.c * Math.log10(LC.a * l + LC.b) + LC.d : LC.e * l + LC.f),
    toRec709: toRec709({ r: [0.684, 0.313], g: [0.221, 0.848], b: [0.0861, -0.102], w: D65 }),
  },
  {
    // Camera Rec.709 video: the BT.709 camera curve (OETF) undone back to scene
    // light, so mid grey (~0.41 code) lands at 0.18. For cameras with no
    // published log maths (DJI D-Log M): put the maker's own log-to-Rec.709 LUT
    // first, then this. Also for footage already shot in a Rec.709 / "Normal"
    // colour mode. Highlights are limited to what the camera's Rec.709 kept.
    id: "rec709-camera", name: "Rec.709 camera video (DJI, GoPro, phones)",
    hint: "Footage in Rec.709: a 'Normal' colour mode, or log footage after the camera maker's own log-to-Rec.709 LUT (e.g. DJI's D-Log M to Rec.709 LUT as the node before).",
    decode: t => (t < 0.081 ? t / 4.5 : Math.pow((t + 0.099) / 1.099, 1 / 0.45)),
    encode: l => (l < 0.018 ? 4.5 * l : 1.099 * Math.pow(Math.max(0, l), 0.45) - 0.099),
    toRec709: [[1, 0, 0], [0, 1, 0], [0, 0, 1]],
  },
];

/** Log code values -> scene-linear Rec.709, gamut-fitted. */
export function logToScene(space: LogSpace, code: Vec3): Vec3 {
  const lin = code.map(space.decode) as Vec3;
  return fitToGamut(mv(space.toRec709, lin));
}

/** sRGB-encoded display value -> Rec.709 Gamma 2.4 (BT.1886) code value with the same light output. */
export function srgbToRec709g24(v: number): number {
  const l = v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  return Math.pow(Math.min(1, Math.max(0, l)), 1 / 2.4);
}
