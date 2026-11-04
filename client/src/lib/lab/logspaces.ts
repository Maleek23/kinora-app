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
 *  - Fujifilm F-Log and F-Log2 / F-Gamut (BT.2020 primaries): Fujifilm "F-Log Data
 *    Sheet" and "F-Log2 Data Sheet".
 *  - Nikon N-Log / N-Gamut (BT.2020 primaries): Nikon "N-Log Specification Document".
 *  - Canon Log 2 (v1.2, the curve current cameras record) / Cinema Gamut: Canon
 *    "Canon Log Gamma Curves" and Cinema Gamut white papers.
 * All of the above were cross-checked against colour-science 0.4.7 (encoding at
 * 0, 0.1%, 1%, 18%, 90%, 4x and 16x grey; gamut matrices to Rec.709). Apple Log 2
 * is not included: Apple's specification for its curve and gamut isn't public in
 * a form we could verify.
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

/** DaVinci Wide Gamut primaries (Blackmagic DWG/Intermediate white paper; colour-science 0.4.7 agrees). D65 white. */
const DWG: Prim = { r: [0.8, 0.313], g: [0.1682, 0.9877], b: [0.079, -0.1155], w: D65 };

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

// ARRI LogC4
const LC4 = (() => { const a = (2 ** 18 - 16) / 117.45, b = (1023 - 95) / 1023, c = 95 / 1023;
  return { a, b, c, s: (7 * Math.log(2) * 2 ** (7 - (14 * c) / b)) / (a * b), t: (2 ** (14 * (-c / b) + 6) - 64) / a }; })();
// Fujifilm F-Log and F-Log2 (reflection in, normalised code value out)
const FL = { cut1: 0.00089, cut2: 0.100537775223865, a: 0.555556, b: 0.009468, c: 0.344676, d: 0.790453, e: 8.735631, f: 0.092864 };
const FL2 = { cut1: 0.000889, cut2: 0.100686685370811, a: 5.555556, b: 0.064829, c: 0.245281, d: 0.384316, e: 8.799461, f: 0.092864 };
const fujiLog = (k: typeof FL) => ({
  decode: (t: number) => (t < k.cut2 ? (t - k.f) / k.e : (Math.pow(10, (t - k.d) / k.c) - k.b) / k.a),
  encode: (l: number) => (l < k.cut1 ? k.e * l + k.f : k.c * Math.log10(k.a * l + k.b) + k.d),
});
// Nikon N-Log
const NL = { cut1: 0.328, cut2: 452 / 1023, a: 650 / 1023, b: 0.0075, c: 150 / 1023, d: 619 / 1023 };
// Canon Log 2 v1.2 (constants in legal range, applied to code values as recorded)
const CL2 = { a: 0.24136077, b: 87.09937546, c: 0.092864125 };
const BT2020: Prim = { r: [0.708, 0.292], g: [0.17, 0.797], b: [0.131, 0.046], w: D65 };
const CINEMA_GAMUT: Prim = { r: [0.74, 0.27], g: [0.17, 1.14], b: [0.08, -0.1], w: D65 };

// Apple Log profile
const AL = { R0: -0.05641088, Rt: 0.01, sigma: 47.28711236, beta: 0.00964052, gamma: 0.08550479, delta: 0.69336945 };

export const LOG_SPACES: LogSpace[] = [
  {
    id: "davinci-intermediate", name: "DaVinci Wide Gamut / Intermediate",
    hint: "Resolve Color Managed (DaVinci Wide Gamut Intermediate), or a Color Space Transform node to DaVinci Wide Gamut / DaVinci Intermediate. Works for any camera.",
    decode: t => (t <= DI.LOG_CUT ? t / DI.M : Math.pow(2, t / DI.C - DI.B) - DI.A),
    encode: l => (l <= DI.LIN_CUT ? l * DI.M : (Math.log2(l + DI.A) + DI.B) * DI.C),
    toRec709: toRec709(DWG),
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
    id: "logc4", name: "ARRI LogC4 / Wide Gamut 4",
    hint: "ARRI ALEXA 35 and later, LogC4 with ARRI Wide Gamut 4.",
    decode: t => (t >= 0 ? (Math.pow(2, (14 * (t - LC4.c)) / LC4.b + 6) - 64) / LC4.a : t * LC4.s + LC4.t),
    encode: l => (l >= LC4.t ? ((Math.log2(LC4.a * l + 64) - 6) / 14) * LC4.b + LC4.c : (l - LC4.t) / LC4.s),
    toRec709: toRec709({ r: [0.7347, 0.2653], g: [0.1424, 0.8576], b: [0.0991, -0.0308], w: D65 }),
  },
  {
    id: "vlog", name: "Panasonic V-Log / V-Gamut",
    hint: "Panasonic Lumix and Varicam footage in V-Log with V-Gamut.",
    decode: t => (t < 0.181 ? (t - 0.125) / 5.6 : Math.pow(10, (t - 0.598206) / 0.241514) - 0.00873),
    encode: l => (l < 0.01 ? 5.6 * l + 0.125 : 0.241514 * Math.log10(l + 0.00873) + 0.598206),
    toRec709: toRec709({ r: [0.73, 0.28], g: [0.165, 0.84], b: [0.1, -0.03], w: D65 }),
  },
  {
    id: "log3g10", name: "RED Log3G10 / RED Wide Gamut",
    hint: "RED cameras (IPP2): Log3G10 with REDWideGamutRGB.",
    decode: t => (t < 0 ? t / 15.1927 - 0.01 : (Math.pow(10, t / 0.224282) - 1) / 155.975327 - 0.01),
    encode: l => { const x = l + 0.01; return x < 0 ? x * 15.1927 : 0.224282 * Math.log10(x * 155.975327 + 1); },
    toRec709: toRec709({ r: [0.780308, 0.304253], g: [0.121595, 1.493994], b: [0.095612, -0.084589], w: D65 }),
  },
  {
    id: "clog3", name: "Canon Log 3 / Cinema Gamut",
    hint: "Canon Cinema EOS and EOS R footage in Canon Log 3 with Cinema Gamut.",
    decode: t => 0.9 * (t < 0.097465473 ? -(Math.pow(10, (0.12783901 - t) / 0.36726845) - 1) / 14.98325
      : t <= 0.15277891 ? (t - 0.12512219) / 1.9754798 : (Math.pow(10, (t - 0.12240537) / 0.36726845) - 1) / 14.98325),
    encode: l => { const x = l / 0.9; return x < -0.014 ? -0.36726845 * Math.log10(-x * 14.98325 + 1) + 0.12783901
      : x <= 0.014 ? 1.9754798 * x + 0.12512219 : 0.36726845 * Math.log10(x * 14.98325 + 1) + 0.12240537; },
    toRec709: toRec709(CINEMA_GAMUT),
  },
  {
    id: "clog2", name: "Canon Log 2 / Cinema Gamut",
    hint: "Canon Cinema EOS and EOS R footage in Canon Log 2 with Cinema Gamut.",
    decode: t => 0.9 * (t < CL2.c ? -(Math.pow(10, (CL2.c - t) / CL2.a) - 1) / CL2.b : (Math.pow(10, (t - CL2.c) / CL2.a) - 1) / CL2.b),
    encode: l => { const x = l / 0.9; return x < 0 ? -(CL2.a * Math.log10(-x * CL2.b + 1)) + CL2.c : CL2.a * Math.log10(x * CL2.b + 1) + CL2.c; },
    toRec709: toRec709(CINEMA_GAMUT),
  },
  {
    id: "flog", name: "Fujifilm F-Log / F-Gamut",
    hint: "Fujifilm X and GFX footage in F-Log (F-Gamut).",
    ...fujiLog(FL),
    toRec709: toRec709(BT2020),
  },
  {
    id: "flog2", name: "Fujifilm F-Log2 / F-Gamut",
    hint: "Fujifilm X-H2S, X-H2, X-T5, GFX100 II and later in F-Log2 (F-Gamut).",
    ...fujiLog(FL2),
    toRec709: toRec709(BT2020),
  },
  {
    id: "nlog", name: "Nikon N-Log / N-Gamut",
    hint: "Nikon Z footage in N-Log (N-Gamut, BT.2020 primaries).",
    decode: t => (t < NL.cut2 ? Math.pow(t / NL.a, 3) - NL.b : Math.exp((t - NL.d) / NL.c)),
    encode: l => (l < NL.cut1 ? NL.a * Math.cbrt(l + NL.b) : NL.c * Math.log(l) + NL.d),
    toRec709: toRec709(BT2020),
  },
  {
    id: "applelog", name: "Apple Log (iPhone)",
    hint: "iPhone 15 Pro and later recording in Apple Log (ProRes Log), Rec.2020 primaries.",
    decode: t => (t >= AL.gamma * Math.log2(AL.Rt + AL.beta) + AL.delta ? Math.pow(2, (t - AL.delta) / AL.gamma) - AL.beta
      : t > 0 ? Math.sqrt(t / AL.sigma) + AL.R0 : AL.R0),
    encode: l => (l >= AL.Rt ? AL.gamma * Math.log2(l + AL.beta) + AL.delta : l >= AL.R0 ? AL.sigma * (l - AL.R0) ** 2 : 0),
    toRec709: toRec709({ r: [0.708, 0.292], g: [0.17, 0.797], b: [0.131, 0.046], w: D65 }),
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

// ------------------------------------------------------------------ Resolve colour management (DWG)

/**
 * Resolve Color Managed projects with a DaVinci WG/Intermediate timeline put
 * their own output transform after every node. With Output DRT (tone mapping)
 * None and no gamut mapping, that transform is plain maths: DaVinci
 * Intermediate decode, DaVinci Wide Gamut -> Rec.709 matrix, Rec.709 Gamma 2.4
 * encode. Both spaces share the D65 white, so no chromatic adaptation is
 * involved (Bradford/CAT02 reduce to the identity).
 *
 * DWG -> Rec.709 (colour-science 0.4.7, linear):
 *   [ 1.8986149 -0.7921762 -0.1064387]
 *   [-0.1689488  1.4889758 -0.3200270]
 *   [-0.1215392 -0.3156759  1.4372150]
 */
const DWG_TO_709: M3 = toRec709(DWG);
const REC709_TO_DWG: M3 = inv(DWG_TO_709);
const DI_SPACE = LOG_SPACES[0];

/**
 * The inverse of Resolve's DWG/Intermediate -> Rec.709 Gamma 2.4 output
 * transform: a Rec.709 Gamma 2.4 code value (0..1, i.e. up to 100 nits) to the
 * DaVinci Intermediate code value that Resolve's output turns back into it.
 * Rec.709 sits inside DaVinci Wide Gamut, so the result is never negative.
 */
export function rec709g24ToDwgIntermediate(v: Vec3): Vec3 {
  const lin = v.map(x => Math.pow(Math.min(1, Math.max(0, x)), 2.4)) as Vec3;
  return mv(REC709_TO_DWG, lin).map(x => DI_SPACE.encode(Math.max(0, x))) as Vec3;
}

/** Resolve's own output transform (Output DRT None): DaVinci Intermediate code -> Rec.709 Gamma 2.4 code, clipped to 0..1. */
export function dwgIntermediateToRec709g24(v: Vec3): Vec3 {
  return mv(DWG_TO_709, v.map(DI_SPACE.decode) as Vec3).map(x => Math.pow(Math.min(1, Math.max(0, x)), 1 / 2.4)) as Vec3;
}
