/**
 * demo-look — a reference transform used by tests, the CLI, and the prototype.
 *
 * It is deliberately NON-linear and pushes colors out of gamut, so it exercises
 * everything the engine must get right: transfer decode, a filmic tone curve, a
 * perceptual saturation push, and hue-preserving gamut mapping. A LUT that
 * reproduces *this* faithfully is a LUT that works.
 */

import { srgbToLinear, linearToSrgb } from "./transfer.ts";
// Vec3 lives in math.ts; spaces.ts only imports it. (Type-stripping runtimes
// never check this, so the mistake survived the color-core test suite and only
// surfaced once the app's tsc pulled the package in.)
import { type Vec3 } from "./math.ts";
import { rgbToLab, labToLch, lchToLab, labToRgbUnclamped } from "./spaces.ts";
import { gamutMap } from "./lut.ts";

// John Hable "Uncharted 2" filmic curve constants (widely used, well documented).
const A = 0.15, B = 0.50, C = 0.10, D = 0.20, E = 0.02, F = 0.30;

function hable(x: number): number {
  const num = x * (A * x + C * B) + D * E;
  const den = x * (A * x + B) + D * F;
  return num / den - E / F;
}
const hableWhite = hable(1 / 0.9);

export interface LookParams {
  readonly contrast: number;   // 0..2, 1 = neutral
  readonly saturation: number; // 0..2, 1 = neutral
  readonly hueShiftDeg: number;
  readonly lift: number;       // shadow lift, 0..1
}

export const DEFAULT_LOOK: LookParams = {
  contrast: 1.15,
  saturation: 1.25,
  hueShiftDeg: -6,
  lift: 0.02,
};

/** A cinematic teal-orange-ish look with filmic roll-off and gamut safety. */
export function demoLook(rgb: Vec3, params: LookParams = DEFAULT_LOOK): Vec3 {
  // 1. decode to linear
  let r = srgbToLinear(rgb[0]);
  let g = srgbToLinear(rgb[1]);
  let b = srgbToLinear(rgb[2]);

  // 2. filmic tone map per channel. Contrast pivots on scene-linear mid-grey
  //    (0.18) and the pre-tone value is clamped to >= 0: you cannot tone-map
  //    negative light, and letting it through pushes very dark colors to a
  //    negative lightness (see gamutMap's lightness-clip note).
  const CONTRAST_PIVOT = 0.18;
  const tone = (x: number) => hable(x) / hableWhite;
  const contrastAt = (x: number) =>
    Math.max(0, (x - CONTRAST_PIVOT) * params.contrast + CONTRAST_PIVOT);
  r = tone(contrastAt(r));
  g = tone(contrastAt(g));
  b = tone(contrastAt(b));

  // 3. shadow lift (mimics film black point)
  r = r * (1 - params.lift) + params.lift;
  g = g * (1 - params.lift) + params.lift;
  b = b * (1 - params.lift) + params.lift;

  // 4. encode back, then perceptual saturation + hue shift in LCh
  let enc: Vec3 = [linearToSrgb(r), linearToSrgb(g), linearToSrgb(b)];
  const lab = rgbToLab(enc);
  const lch = labToLch(lab);
  const shifted = lchToLab({
    l: lch.l,
    c: lch.c * params.saturation,
    h: (lch.h + params.hueShiftDeg + 360) % 360,
  });

  // 5. hue-preserving gamut compression (out-of-gamut is real here)
  const out = labToRgbUnclamped(shifted);
  return gamutMap(out);
}

/** Identity transform — used to prove the engine preserves a no-op. */
export function identity(rgb: Vec3): Vec3 {
  return [rgb[0], rgb[1], rgb[2]];
}
