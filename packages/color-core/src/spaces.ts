/**
 * Color spaces: primaries -> matrices (derived, not transcribed), chromatic
 * adaptation, and the space-to-space transform. Plus CIELAB.
 *
 * Matrices are DERIVED from published chromaticities + white points using the
 * standard method. Deriving beats transcribing: it removes a class of silent
 * typo bugs and makes the provenance auditable.
 */

import { mat3Apply, mat3Invert, mat3Mul, mat3Diag, clamp01, type Mat3, type Vec3 } from "./math.ts";
import {
  srgbToLinear, linearToSrgb,
  gammaToLinear, linearToGamma,
  linearToACEScct, acescctToLinear,
} from "./transfer.ts";

export interface Chromaticity {
  readonly x: number;
  readonly y: number;
}

export interface Primaries {
  readonly r: Chromaticity;
  readonly g: Chromaticity;
  readonly b: Chromaticity;
  readonly white: Chromaticity;
}

// --- Published primaries -----------------------------------------------------

export const PRIMARIES: Record<string, Primaries> = {
  srgb: {
    r: { x: 0.64, y: 0.33 },
    g: { x: 0.30, y: 0.60 },
    b: { x: 0.15, y: 0.06 },
    white: { x: 0.3127, y: 0.3290 }, // D65
  },
  "p3-d65": {
    r: { x: 0.680, y: 0.320 },
    g: { x: 0.265, y: 0.690 },
    b: { x: 0.150, y: 0.060 },
    white: { x: 0.3127, y: 0.3290 }, // D65
  },
  rec2020: {
    r: { x: 0.708, y: 0.292 },
    g: { x: 0.170, y: 0.797 },
    b: { x: 0.131, y: 0.046 },
    white: { x: 0.3127, y: 0.3290 }, // D65
  },
  // ACES AP0 / AP1 share the ACES white (D60-ish at x=0.32168 y=0.33767).
  ap0: {
    r: { x: 0.7347, y: 0.2653 },
    g: { x: 0.0000, y: 1.0000 },
    b: { x: 0.0001, y: -0.0770 },
    white: { x: 0.32168, y: 0.33767 },
  },
  ap1: {
    r: { x: 0.713, y: 0.293 },
    g: { x: 0.165, y: 0.830 },
    b: { x: 0.128, y: 0.044 },
    white: { x: 0.32168, y: 0.33767 },
  },
};

function xyToXYZ(c: Chromaticity): Vec3 {
  return [c.x / c.y, 1, (1 - c.x - c.y) / c.y];
}

/** Derive the linear-RGB -> XYZ matrix from primaries + white point. */
export function rgbToXyzMatrix(p: Primaries): Mat3 {
  const H: Mat3 = [
    p.r.x / p.r.y, p.g.x / p.g.y, p.b.x / p.b.y,
    1, 1, 1,
    (1 - p.r.x - p.r.y) / p.r.y, (1 - p.g.x - p.g.y) / p.g.y, (1 - p.b.x - p.b.y) / p.b.y,
  ];
  const W = xyToXYZ(p.white);
  const S = mat3Apply(mat3Invert(H), W);
  return mat3Mul(H, mat3Diag(S));
}

export function xyzToRgbMatrix(p: Primaries): Mat3 {
  return mat3Invert(rgbToXyzMatrix(p));
}

// --- Chromatic adaptation (Bradford) ----------------------------------------

const BRADFORD: Mat3 = [
  0.8951, 0.2664, -0.1614,
  -0.7502, 1.7135, 0.0367,
  0.0389, -0.0685, 1.0296,
];
const BRADFORD_INV: Mat3 = mat3Invert(BRADFORD);

/** Von-Kries/Bradford adaptation matrix from `from` white to `to` white. */
export function adaptationMatrix(from: Chromaticity, to: Chromaticity): Mat3 {
  const s = mat3Apply(BRADFORD, xyToXYZ(from));
  const d = mat3Apply(BRADFORD, xyToXYZ(to));
  const scale: Vec3 = [d[0] / s[0], d[1] / s[1], d[2] / s[2]];
  return mat3Mul(BRADFORD_INV, mat3Mul(mat3Diag(scale), BRADFORD));
}

// --- Space registry ----------------------------------------------------------

export type SpaceId =
  | "srgb" | "rec709" | "p3-d65" | "rec2020"
  | "acescg" | "acescct" | "aces2065-1";

type Decode = (c: number) => number;
type Encode = (x: number) => number;

interface Space {
  readonly primariesKey: keyof typeof PRIMARIES | string;
  readonly decode: Decode;
  readonly encode: Encode;
}

// Rec.709 shares sRGB primaries + white; differs only in transfer function.
const REC709_GAMMA = 2.4;

export const SPACES: Record<SpaceId, Space> = {
  srgb: { primariesKey: "srgb", decode: srgbToLinear, encode: linearToSrgb },
  rec709: {
    primariesKey: "srgb",
    decode: (c) => gammaToLinear(c, REC709_GAMMA),
    encode: (x) => linearToGamma(x, REC709_GAMMA),
  },
  "p3-d65": {
    primariesKey: "p3-d65",
    decode: (c) => gammaToLinear(c, 2.2),
    encode: (x) => linearToGamma(x, 2.2),
  },
  rec2020: {
    primariesKey: "rec2020",
    decode: (c) => gammaToLinear(c, 1 / 0.45),
    encode: (x) => linearToGamma(x, 1 / 0.45),
  },
  acescg: {
    primariesKey: "ap1",
    decode: (c) => c, // ACEScg is already scene-linear
    encode: (x) => x,
  },
  acescct: {
    primariesKey: "ap1",
    decode: acescctToLinear,
    encode: linearToACEScct,
  },
  "aces2065-1": {
    primariesKey: "ap0",
    decode: (c) => c, // AP0 is scene-linear
    encode: (x) => x,
  },
};

/** Reference white used for CIELAB and for the canonical working XYZ. */
export const D65: Chromaticity = { x: 0.3127, y: 0.3290 };

/** Transform an encoded RGB triple from one space to another. */
export function transform(rgb: Vec3, from: SpaceId, to: SpaceId): Vec3 {
  if (from === to) return [rgb[0], rgb[1], rgb[2]];
  const F = SPACES[from];
  const T = SPACES[to];
  const fp = PRIMARIES[F.primariesKey];
  const tp = PRIMARIES[T.primariesKey];

  const lin: Vec3 = [F.decode(rgb[0]), F.decode(rgb[1]), F.decode(rgb[2])];
  const xyzFrom = mat3Apply(rgbToXyzMatrix(fp), lin);
  const xyzToD65 = mat3Apply(adaptationMatrix(fp.white, D65), xyzFrom);
  const xyzTo = mat3Apply(adaptationMatrix(D65, tp.white), xyzToD65);
  const linTo = mat3Apply(xyzToRgbMatrix(tp), xyzTo);
  return [T.encode(linTo[0]), T.encode(linTo[1]), T.encode(linTo[2])];
}

// --- CIELAB (D65) ------------------------------------------------------------

export interface Lab {
  readonly l: number;
  readonly a: number;
  readonly b: number;
}

const D65_WHITE_XYZ: Vec3 = (() => {
  const w = xyToXYZ(D65);
  return [w[0], w[1], w[2]];
})();

const LAB_EPS = 216 / 24389; // (6/29)^3
const LAB_KAPPA = 24389 / 27; // (29/3)^3

function labF(t: number): number {
  return t > LAB_EPS ? Math.cbrt(t) : (LAB_KAPPA * t + 16) / 116;
}
function labFInv(t: number): number {
  const t3 = t * t * t;
  return t3 > LAB_EPS ? t3 : (116 * t - 16) / LAB_KAPPA;
}

/** Encoded sRGB -> CIELAB (D65). */
export function rgbToLab(rgb: Vec3, space: SpaceId = "srgb"): Lab {
  const s = SPACES[space];
  const p = PRIMARIES[s.primariesKey];
  const lin: Vec3 = [s.decode(rgb[0]), s.decode(rgb[1]), s.decode(rgb[2])];
  const xyz = mat3Apply(rgbToXyzMatrix(p), lin);
  const xyzD65 = mat3Apply(adaptationMatrix(p.white, D65), xyz);

  const x = xyzD65[0] / D65_WHITE_XYZ[0];
  const y = xyzD65[1] / D65_WHITE_XYZ[1];
  const z = xyzD65[2] / D65_WHITE_XYZ[2];

  const fx = labF(x), fy = labF(y), fz = labF(z);
  return { l: 116 * fy - 16, a: 500 * (fx - fy), b: 200 * (fy - fz) };
}

/**
 * CIELAB (D65) -> encoded sRGB, UNCLAMPED.
 * Out-of-gamut colors come back as values outside [0,1] (and sRGB-encoded
 * negatives are sign-mirrored so the value stays finite and monotonic).
 * Gamut mapping needs this; the public `labToRgb` clamps.
 */
export function labToRgbUnclamped(lab: Lab): Vec3 {
  const fy = (lab.l + 16) / 116;
  const fx = lab.a / 500 + fy;
  const fz = fy - lab.b / 200;

  const x = labFInv(fx) * D65_WHITE_XYZ[0];
  const y = labFInv(fy) * D65_WHITE_XYZ[1];
  const z = labFInv(fz) * D65_WHITE_XYZ[2];

  const m = SPACES.srgb;
  const p = PRIMARIES[m.primariesKey];
  const lin = mat3Apply(xyzToRgbMatrix(p), [x, y, z]);
  return [m.encode(lin[0]), m.encode(lin[1]), m.encode(lin[2])];
}

/** CIELAB (D65) -> encoded sRGB (clamped to [0,1]). */
export function labToRgb(lab: Lab): Vec3 {
  const v = labToRgbUnclamped(lab);
  return [clamp01(v[0]), clamp01(v[1]), clamp01(v[2])];
}

export interface LCh { readonly l: number; readonly c: number; readonly h: number; }

export function labToLch(lab: Lab): LCh {
  const c = Math.hypot(lab.a, lab.b);
  let h = (Math.atan2(lab.b, lab.a) * 180) / Math.PI;
  if (h < 0) h += 360;
  return { l: lab.l, c, h };
}

export function lchToLab(lch: LCh): Lab {
  const r = (lch.h * Math.PI) / 180;
  return { l: lch.l, a: lch.c * Math.cos(r), b: lch.c * Math.sin(r) };
}
