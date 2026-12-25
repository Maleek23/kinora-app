/**
 * Auto balance: before the look, ease this photo's colour cast and fix clear
 * under- or over-exposure, so one look holds up across very different shots
 * (a yellow indoor phone photo, a dim daylight frame). Measured per photo, never
 * part of a look: LUT files and saved looks are unchanged.
 *
 * It's deliberately gentle. Colour: half of the cast over likely-neutral
 * midtones, each channel within ±12%, and nothing for a cast under ~3%.
 * Exposure: brighten only when nothing in the frame comes near white (and it
 * isn't a night shot), darken only when most of the frame is very bright; up to
 * about 0.7 stop. Mood lighting and dark backgrounds are left alone.
 */
export type Gain = [number, number, number];

export interface AutoBalance {
  /** Linear RGB multipliers for the colour cast (luminance kept). */
  wb: Gain;
  /** Exposure change in stops. */
  ev: number;
}

const NONE: AutoBalance = { wb: [1, 1, 1], ev: 0 };
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const luma = (r: number, g: number, b: number) => 0.2126 * r + 0.7152 * g + 0.0722 * b;

/** Measure from linear Rec.709 RGB triples (a small copy of the photo is plenty). */
export function measureAutoBalance(rgb: ArrayLike<number>): AutoBalance {
  const n = Math.floor(rgb.length / 3);
  if (n < 100) return NONE;
  const ys = new Float32Array(n);
  let sr = 0, sg = 0, sb = 0, k = 0;
  for (let i = 0; i < n; i++) {
    const r = rgb[i * 3], g = rgb[i * 3 + 1], b = rgb[i * 3 + 2];
    const y = luma(r, g, b), mx = Math.max(r, g, b), mn = Math.min(r, g, b);
    ys[i] = y;
    // Midtones that aren't strongly coloured objects: where a cast shows
    if (y > 0.02 && y < 0.9 && (mx - mn) / Math.max(mx, 1e-6) < 0.45) { sr += r; sg += g; sb += b; k++; }
  }

  // Colour: move half way toward neutral over those midtones
  let wb: Gain = [1, 1, 1];
  if (k >= 50) {
    const avg: Gain = [sr / k, sg / k, sb / k], y = luma(...avg);
    const full = avg.map(c => y / Math.max(c, 1e-6)) as Gain;
    const cast = Math.max(...full.map(g => Math.abs(Math.log(g))));
    if (cast > 0.03) {
      const half = full.map(g => clamp(Math.sqrt(g), 0.88, 1.12)) as Gain;
      const l = luma(...half);
      wb = half.map(g => g / l) as Gain;
    }
  }

  // Exposure: only clear mistakes
  const sorted = Array.from(ys).sort((a, b) => a - b);
  const p50 = sorted[Math.floor(n * 0.5)], p97 = sorted[Math.floor(n * 0.97)];
  let ev = 0;
  if (p97 < 0.4 && p50 >= 0.02) ev = clamp(Math.log2(0.62 / Math.max(p97, 1e-4)), 0, 1) * 0.7;
  else if (p50 > 0.45) ev = clamp(Math.log2(0.3 / p50), -1, 0) * 0.6;
  if (Math.abs(ev) < 0.08) ev = 0;

  return { wb, ev };
}

/** The multipliers to apply at a strength (0 = none, 1 = the measured balance). */
export function autoGain(m: AutoBalance, strength: number): Gain | undefined {
  const s = clamp(strength, 0, 1);
  if (s <= 0 || (m.ev === 0 && m.wb.every(g => g === 1))) return undefined;
  const e = Math.pow(2, m.ev * s);
  return m.wb.map(g => Math.pow(g, s) * e) as Gain;
}

/** Linear Rec.709 triples from 8-bit sRGB RGBA pixels. */
export function linearFromRgba(px: ArrayLike<number>): Float32Array {
  const lin = new Float32Array((px.length / 4) * 3);
  for (let i = 0, j = 0; i < px.length; i += 4, j += 3) for (let c = 0; c < 3; c++) {
    const v = px[i + c] / 255;
    lin[j + c] = v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  }
  return lin;
}

/** A short, plain description of what auto balance did, for the Light panel. */
export function describeAutoBalance(m: AutoBalance): string {
  const parts: string[] = [];
  const [r, g, b] = m.wb;
  if (Math.abs(r - b) > 0.02) parts.push(r > b ? "warmed a cool cast" : "cooled a warm cast");
  else if (Math.abs(g - (r + b) / 2) > 0.015) parts.push(g > (r + b) / 2 ? "eased a magenta cast" : "eased a green cast");
  if (m.ev > 0) parts.push(`brightened ${m.ev.toFixed(1)} stop`);
  if (m.ev < 0) parts.push(`darkened ${(-m.ev).toFixed(1)} stop`);
  return parts.length ? `On this photo: ${parts.join(", ")}.` : "This photo is already balanced: nothing to change.";
}
