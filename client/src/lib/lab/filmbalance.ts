/**
 * "As shot on film": film can't white-balance. A tungsten stock (balanced for
 * ~3200 K) shot in daylight turns teal; a daylight stock (~5500 K) under
 * tungsten turns orange. A camera photo, by contrast, is already balanced for
 * the light it was shot in. To render it as the film would have recorded the
 * same scene, adapt from the scene illuminant (what the camera corrected for)
 * to the stock's balance before the film simulator: a Bradford chromatic
 * adaptation in linear Rec.709.
 *
 * Calibrated on real CineStill 800T (a tungsten cine stock) vs digital pairs of
 * the same scenes: lab scans keep about a third of the full physical cast (the
 * scanner corrects the rest), so the slider's 1.0 is LAB_SCAN of the full
 * adaptation. At 1.0 the tungsten looks land about 18% closer (dE00) to the real
 * scans than the neutral looks (9.3-9.5 vs 11.4-11.6 mean dE00 on 4 aligned pairs).
 */
import type { Vec3 } from "./pipeline";

type M3 = number[][];
const mul = (a: M3, b: M3): M3 => a.map(r => b[0].map((_, j) => r.reduce((s, v, k) => s + v * b[k][j], 0)));
const mv = (m: M3, v: Vec3): Vec3 => [0, 1, 2].map(i => m[i][0] * v[0] + m[i][1] * v[1] + m[i][2] * v[2]) as Vec3;
function inv(m: M3): M3 {
  const [a, b, c] = m[0], [d, e, f] = m[1], [g, h, i] = m[2];
  const A = e * i - f * h, B = -(d * i - f * g), C = d * h - e * g, det = a * A + b * B + c * C;
  return [[A, -(b * i - c * h), b * f - c * e], [B, a * i - c * g, -(a * f - c * d)], [C, -(a * h - b * g), a * e - b * d]].map(r => r.map(v => v / det));
}

const RGB709_TO_XYZ: M3 = [[0.4124564, 0.3575761, 0.1804375], [0.2126729, 0.7151522, 0.072175], [0.0193339, 0.119192, 0.9503041]];
const XYZ_TO_RGB709 = inv(RGB709_TO_XYZ);
const BRADFORD: M3 = [[0.8951, 0.2664, -0.1614], [-0.7502, 1.7135, 0.0367], [0.0389, -0.0685, 1.0296]];
const BRADFORD_INV = inv(BRADFORD);

/** Chromaticity of a Planckian (blackbody) light, Kim et al. 2002 cubic fit, 1667-25000 K. */
export function kelvinToXy(K: number): [number, number] {
  const T = Math.min(25000, Math.max(1667, K));
  const x = T <= 4000
    ? -0.2661239e9 / T ** 3 - 0.2343589e6 / T ** 2 + 0.8776956e3 / T + 0.17991
    : -3.0258469e9 / T ** 3 + 2.1070379e6 / T ** 2 + 0.2226347e3 / T + 0.24039;
  const y = T <= 2222 ? -1.1063814 * x ** 3 - 1.3481102 * x ** 2 + 2.18555832 * x - 0.20219683
    : T <= 4000 ? -0.9549476 * x ** 3 - 1.37418593 * x ** 2 + 2.09137015 * x - 0.16748867
      : 3.081758 * x ** 3 - 5.8733867 * x ** 2 + 3.75112997 * x - 0.37001483;
  return [x, y];
}

/** Correlated colour temperature of an xy chromaticity (McCamy 1992). */
export function xyToKelvin(x: number, y: number): number {
  const n = (x - 0.332) / (0.1858 - y);
  return 449 * n ** 3 + 3525 * n ** 2 + 6823.3 * n + 5520.33;
}

const xyToXyz = ([x, y]: [number, number]): Vec3 => [x / y, 1, (1 - x - y) / y];

/** Linear Rec.709 matrix that makes colours neutral under `fromK` read as they would under `toK`. */
function adaptation(fromK: number, toK: number): M3 {
  const s = mv(BRADFORD, xyToXyz(kelvinToXy(fromK))), d = mv(BRADFORD, xyToXyz(kelvinToXy(toK)));
  const D: M3 = [[d[0] / s[0], 0, 0], [0, d[1] / s[1], 0], [0, 0, d[2] / s[2]]];
  return mul(XYZ_TO_RGB709, mul(BRADFORD_INV, mul(D, mul(BRADFORD, RGB709_TO_XYZ))));
}

/** The light each camera negative is balanced for. */
const TUNGSTEN = new Set(["kodak5219", "kodak5213", "kodak5277", "kodak5293", "kodakExr5248", "kodak5247ii", "fujiEterna500", "fujiEterna500Vivid"]);
export const TUNGSTEN_K = 3200, DAYLIGHT_K = 5500;
export function stockBalanceK(simChain: string): number {
  return TUNGSTEN.has(simChain.split("-")[0]) ? TUNGSTEN_K : DAYLIGHT_K;
}

/** Share of the full physical cast that a lab scan keeps (measured, see header). */
export const LAB_SCAN = 0.35;

/** When a photo carries no colour-temperature metadata: assume the camera balanced for daylight. */
export const DEFAULT_SCENE_K = 5600;

const cache = new Map<string, M3>();
/**
 * Matrix to apply to scene-linear Rec.709 before the film: the camera's balance
 * (sceneK) undone toward the stock's balance (stockK). `amount` 0..1 moves the
 * effective balance from "neutral" (no change) to "as shot on film and lab
 * scanned" (LAB_SCAN of the full cast), linearly in mireds, which is how colour
 * temperature is perceived.
 */
export function filmBalanceMatrix(sceneK: number, stockK: number, amount: number): M3 | null {
  if (!(amount > 0)) return null;
  const a = Math.min(1, amount) * LAB_SCAN;
  const eff = 1 / (1 / sceneK + a * (1 / stockK - 1 / sceneK));
  const key = `${Math.round(sceneK)}|${Math.round(eff)}`;
  let m = cache.get(key);
  // Colours neutral for film balanced at `eff` are what the scene light (sceneK) shows as neutral
  if (!m) { m = adaptation(eff, sceneK); cache.set(key, m); }
  return m;
}

export const applyMatrix = (m: M3, c: Vec3): Vec3 => mv(m, c);

/**
 * Rough scene-illuminant estimate for photos without metadata. Cameras usually
 * white-balance already, so a near-neutral image says little: assume daylight.
 * A strong overall warm or cool cast (night streets, tungsten interiors the
 * camera only partly corrected) is taken as evidence of that light.
 * `rgb` is linear Rec.709 pixel data (r,g,b triples).
 */
export function estimateSceneKelvin(rgb: ArrayLike<number>): number {
  let sr = 0, sg = 0, sb = 0, n = 0;
  for (let i = 0; i < rgb.length; i += 3) {
    const r = rgb[i], g = rgb[i + 1], b = rgb[i + 2];
    const y = 0.2126 * r + 0.7152 * g + 0.0722 * b, mx = Math.max(r, g, b), mn = Math.min(r, g, b);
    // mid tones that aren't strongly coloured objects (grey-world over likely-neutral surfaces)
    if (y < 0.02 || y > 0.9 || (mx - mn) / Math.max(mx, 1e-6) > 0.45) continue;
    sr += r; sg += g; sb += b; n++;
  }
  if (n < 50) return DEFAULT_SCENE_K;
  const X = 0.4124564 * sr + 0.3575761 * sg + 0.1804375 * sb, Y = 0.2126729 * sr + 0.7151522 * sg + 0.072175 * sb, Z = 0.0193339 * sr + 0.119192 * sg + 0.9503041 * sb;
  const s = X + Y + Z, cct = xyToKelvin(X / s, Y / s);
  if (!Number.isFinite(cct)) return DEFAULT_SCENE_K;
  // Within ~35 mireds of D65 the camera balanced it: treat as daylight
  if (Math.abs(1e6 / cct - 1e6 / 6504) < 35) return DEFAULT_SCENE_K;
  // The residual cast says the light was warmer/cooler than what the camera corrected to
  return Math.min(7500, Math.max(2500, 1 / (1 / DEFAULT_SCENE_K + (1 / cct - 1 / 6504))));
}
