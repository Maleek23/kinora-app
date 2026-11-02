/**
 * 3D LUT: sampling, interpolation, application, and gamut mapping.
 *
 * Storage is a flat Float64Array in RED-FASTEST order, matching the .cube and
 * .3dl specs: linearIndex(r,g,b) = r + g*N + b*N*N.
 *
 * Interpolation default is TETRAHEDRAL. Trilinear is provided for comparison
 * only. Tetrahedral is exact on grid nodes, preserves the neutral (R=G=B) axis,
 * and produces measurably lower ΔE — see test/interp.test.ts.
 *
 * There is deliberately NO blur/smoothing pass. The previous implementation
 * box-filtered every LUT to hide banding caused by nearest-neighbour
 * application; that silently corrupts the transform. Fix the interpolation,
 * don't blur the data.
 */

import { clamp, clamp01, type Vec3 } from "./math.ts";
import { rgbToLab, labToLch, lchToLab, labToRgbUnclamped, type Lab } from "./spaces.ts";

export type Interp = "tetrahedral" | "trilinear";

export interface Lut3D {
  readonly size: number;
  /** length = size^3 * 3, red-fastest */
  readonly data: Float64Array;
}

/** Linear index for red-fastest storage. */
export function lutIndex(size: number, r: number, g: number, b: number): number {
  return (r + g * size + b * size * size) * 3;
}

export function makeLut(size: number): Lut3D {
  return { size, data: new Float64Array(size * size * size * 3) };
}

export interface SampleOptions {
  /** input domain; defaults to [0,1]^3 */
  readonly domainMin?: Vec3;
  readonly domainMax?: Vec3;
}

/**
 * Sample a continuous function onto an N^3 grid (identity/domain mapping).
 * Deterministic: the grid walk order is fixed, so output is byte-stable.
 */
export function sampleLut(
  fn: (c: Vec3) => Vec3,
  size: number,
  opts: SampleOptions = {}
): Lut3D {
  if (!Number.isInteger(size) || size < 2) {
    throw new Error(`sampleLut: size must be an integer >= 2, got ${size}`);
  }
  const dMin = opts.domainMin ?? [0, 0, 0];
  const dMax = opts.domainMax ?? [1, 1, 1];
  const lut = makeLut(size);
  const step = 1 / (size - 1);

  for (let b = 0; b < size; b++) {
    for (let g = 0; g < size; g++) {
      for (let r = 0; r < size; r++) {
        const input: Vec3 = [
          dMin[0] + (dMax[0] - dMin[0]) * r * step,
          dMin[1] + (dMax[1] - dMin[1]) * g * step,
          dMin[2] + (dMax[2] - dMin[2]) * b * step,
        ];
        const out = fn(input);
        const i = lutIndex(size, r, g, b);
        lut.data[i] = out[0];
        lut.data[i + 1] = out[1];
        lut.data[i + 2] = out[2];
      }
    }
  }
  return lut;
}

function corner(
  lut: Lut3D,
  r: number, g: number, b: number, out: [number, number, number]
): void {
  const i = lutIndex(lut.size, r, g, b);
  out[0] = lut.data[i];
  out[1] = lut.data[i + 1];
  out[2] = lut.data[i + 2];
}

/** Apply a LUT to one color with the chosen interpolation. */
export function applyLut(lut: Lut3D, rgb: Vec3, interp: Interp = "tetrahedral"): Vec3 {
  const N = lut.size;
  const pos = [clamp01(rgb[0]), clamp01(rgb[1]), clamp01(rgb[2])].map((c) => c * (N - 1));
  const i = Math.min(Math.floor(pos[0]), N - 2);
  const j = Math.min(Math.floor(pos[1]), N - 2);
  const k = Math.min(Math.floor(pos[2]), N - 2);
  const fr = pos[0] - i;
  const fg = pos[1] - j;
  const fb = pos[2] - k;

  const c000: [number, number, number] = [0, 0, 0]; corner(lut, i, j, k, c000);
  const c100: [number, number, number] = [0, 0, 0]; corner(lut, i + 1, j, k, c100);
  const c010: [number, number, number] = [0, 0, 0]; corner(lut, i, j + 1, k, c010);
  const c001: [number, number, number] = [0, 0, 0]; corner(lut, i, j, k + 1, c001);
  const c110: [number, number, number] = [0, 0, 0]; corner(lut, i + 1, j + 1, k, c110);
  const c101: [number, number, number] = [0, 0, 0]; corner(lut, i + 1, j, k + 1, c101);
  const c011: [number, number, number] = [0, 0, 0]; corner(lut, i, j + 1, k + 1, c011);
  const c111: [number, number, number] = [0, 0, 0]; corner(lut, i + 1, j + 1, k + 1, c111);

  const out: [number, number, number] = [0, 0, 0];

  if (interp === "trilinear") {
    for (let c = 0; c < 3; c++) {
      const x00 = c000[c] + (c100[c] - c000[c]) * fr;
      const x10 = c010[c] + (c110[c] - c010[c]) * fr;
      const x01 = c001[c] + (c101[c] - c001[c]) * fr;
      const x11 = c011[c] + (c111[c] - c011[c]) * fr;
      const y0 = x00 + (x10 - x00) * fg;
      const y1 = x01 + (x11 - x01) * fg;
      out[c] = y0 + (y1 - y0) * fb;
    }
    return out;
  }

  // Tetrahedral: pick the tetrahedron by the ordering of (fr, fg, fb).
  let c0: [number, number, number];
  let c1: [number, number, number];
  let c2: [number, number, number];
  let w0: number, w1: number, w2: number, w3: number;

  if (fr >= fg && fg >= fb) {
    c0 = c000; c1 = c100; c2 = c110; w0 = 1 - fr; w1 = fr - fg; w2 = fg - fb; w3 = fb;
  } else if (fr >= fb && fb >= fg) {
    c0 = c000; c1 = c100; c2 = c101; w0 = 1 - fr; w1 = fr - fb; w2 = fb - fg; w3 = fg;
  } else if (fb >= fr && fr >= fg) {
    c0 = c000; c1 = c001; c2 = c101; w0 = 1 - fb; w1 = fb - fr; w2 = fr - fg; w3 = fg;
  } else if (fb >= fg && fg >= fr) {
    c0 = c000; c1 = c001; c2 = c011; w0 = 1 - fb; w1 = fb - fg; w2 = fg - fr; w3 = fr;
  } else if (fg >= fb && fb >= fr) {
    c0 = c000; c1 = c010; c2 = c011; w0 = 1 - fg; w1 = fg - fb; w2 = fb - fr; w3 = fr;
  } else {
    c0 = c000; c1 = c010; c2 = c110; w0 = 1 - fg; w1 = fg - fr; w2 = fr - fb; w3 = fb;
  }

  for (let c = 0; c < 3; c++) {
    out[c] = w0 * c0[c] + w1 * c1[c] + w2 * c2[c] + w3 * c111[c];
  }
  return out;
}

/** Apply a LUT to a flat RGB(A) float buffer in place. */
export function applyLutBuffer(
  lut: Lut3D,
  pixels: Float32Array | Float64Array,
  channels: number,
  interp: Interp = "tetrahedral"
): void {
  for (let i = 0; i < pixels.length; i += channels) {
    const out = applyLut(lut, [pixels[i], pixels[i + 1], pixels[i + 2]], interp);
    pixels[i] = out[0];
    pixels[i + 1] = out[1];
    pixels[i + 2] = out[2];
  }
}

// --- Gamut mapping -----------------------------------------------------------

const GAMUT_EPS = 1e-6;

export function isInGamut(rgb: Vec3, eps = GAMUT_EPS): boolean {
  return (
    rgb[0] >= -eps && rgb[0] <= 1 + eps &&
    rgb[1] >= -eps && rgb[1] <= 1 + eps &&
    rgb[2] >= -eps && rgb[2] <= 1 + eps
  );
}

/**
 * Hue-preserving gamut compression in LCh: binary-search the largest chroma at
 * the color's lightness and hue that still lands inside the RGB cube. This
 * keeps hue constant (unlike per-channel clipping, which shifts hue and is
 * visibly wrong on saturated reds and skin).
 */
export function gamutMap(rgb: Vec3): Vec3 {
  if (isInGamut(rgb)) {
    return [clamp01(rgb[0]), clamp01(rgb[1]), clamp01(rgb[2])];
  }
  const lab = rgbToLab(rgb);
  if (!Number.isFinite(lab.l) || !Number.isFinite(lab.a) || !Number.isFinite(lab.b)) {
    return [clamp01(rgb[0]), clamp01(rgb[1]), clamp01(rgb[2])];
  }
  const lch = labToLch(lab);

  // Lightness is clipped into the displayable range FIRST. Reducing chroma
  // alone can never recover a color whose lightness is outside [0,100] — which
  // is exactly what a contrast/toe operation produces on very dark input. With
  // the old chroma-only search, sub-black colors collapsed to pure black,
  // creating a dE~17 discontinuity. Clipping L first makes the map continuous.
  const L = clamp(lch.l, 0, 100);

  let lo = 0;
  let hi = Math.max(lch.c, 0);
  let best = 0;
  for (let n = 0; n < 24; n++) {
    const mid = (lo + hi) / 2;
    const test = labToRgbUnclamped(lchToLab({ l: L, c: mid, h: lch.h }));
    if (isInGamut(test)) {
      best = mid;
      lo = mid;
    } else {
      hi = mid;
    }
    if (hi - lo < 0.01) break;
  }
  const out = labToRgbUnclamped(lchToLab({ l: L, c: best, h: lch.h }));
  return [clamp01(out[0]), clamp01(out[1]), clamp01(out[2])];
}

export type { Lab };
