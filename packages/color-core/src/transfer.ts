/**
 * Transfer functions: code value <-> linear light.
 *
 * A transfer function is NOT a color space. Keeping these separate (and typed)
 * is deliberate: conflating gamma with primaries is the most common color bug.
 */

/** sRGB EOTF: encoded [0,1] -> linear. (IEC 61966-2-1, exact piecewise.) */
export function srgbToLinear(c: number): number {
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

/** sRGB OETF: linear -> encoded [0,1]. */
export function linearToSrgb(x: number): number {
  return x <= 0.0031308 ? 12.92 * x : 1.055 * Math.pow(x, 1 / 2.4) - 0.055;
}

/** Pure power gamma encode/decode (e.g. Rec.709 display gamma 2.4). */
export function gammaToLinear(c: number, gamma: number): number {
  return Math.pow(Math.max(c, 0), gamma);
}
export function linearToGamma(x: number, gamma: number): number {
  return Math.pow(Math.max(x, 0), 1 / gamma);
}

const ACESCCT_A = 0.0078125;
const ACESCCT_B = 10.5402377416545;
const ACESCCT_C = 0.0729055341958355;

/** ACEScct OETF: linear ACEScg -> ACEScct (log). Academy S-2016-001. */
export function linearToACEScct(x: number): number {
  return x > ACESCCT_A ? (Math.log2(x) + 9.72) / 17.52 : ACESCCT_B * x + ACESCCT_C;
}

/** ACEScct EOTF: ACEScct -> linear ACEScg. */
export function acescctToLinear(y: number): number {
  return y > 0.155251141552511
    ? Math.pow(2, y * 17.52 - 9.72)
    : (y - ACESCCT_C) / ACESCCT_B;
}
