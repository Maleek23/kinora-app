/**
 * Region matching for Look Lab: instead of one global colour transfer, find the
 * parts of a picture (skin, hair, sky, greenery, everything else), measure each
 * part of the reference, and move each part of the photo toward its own
 * counterpart. A global transfer pulls a fair face toward a deep-skinned
 * reference's skin, or a red-haired photo toward the reference's black hair; per
 * region, skin only borrows the grade's tint, and each region is held back by
 * its own limits.
 *
 * Finding the regions is colour and position rules, not a trained model: good
 * on daylight portraits and landscapes, rough on hair and on scenes where
 * clothing or wood is skin-coloured. Swap `segment` for a model later; the
 * rest stays.
 *
 * This works on the photo itself, pixel by pixel, so it is app-only: an exported
 * .cube can carry the global part of a look, never the per-region part.
 */
import { labToSrgb, srgbToLab } from "./pipeline";
import type { Pixels } from "./analyzer";

type Vec3 = [number, number, number];

export const REGIONS = ["skin", "hair", "sky", "green", "other"] as const;
export type Region = (typeof REGIONS)[number];

export interface RegionStat { share: number; mean: Vec3; std: Vec3; chroma: number; hue: number }
/** A picture's regions, measured. Small enough to store with a look. */
export type RegionProfile = Partial<Record<Region, RegionStat>>;

export interface RegionSetting { on: boolean; strength: number }
export interface RegionMatchOptions {
  /** 0 = the photo untouched, 1 = the full match */
  amount: number;
  regions: Record<Region, RegionSetting>;
}
export const DEFAULT_REGION_OPTIONS: RegionMatchOptions = {
  amount: 0.7,
  regions: { skin: { on: true, strength: 1 }, hair: { on: true, strength: 1 }, sky: { on: true, strength: 1 }, green: { on: true, strength: 1 }, other: { on: true, strength: 1 } },
};

/** Below this share of the picture a region is too small to measure or match. */
const MIN_SHARE = 0.015;
const SEG_EDGE = 160;

const hueOf = (a: number, b: number) => ((Math.atan2(b, a) * 180) / Math.PI + 360) % 360;

/** The picture, small, in Lab. */
function smallLab(px: Pixels, edge = SEG_EDGE) {
  const s = Math.min(1, edge / Math.max(px.width, px.height));
  const w = Math.max(1, Math.round(px.width * s)), h = Math.max(1, Math.round(px.height * s));
  const lab = new Float32Array(w * h * 3);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    // average the source pixels this cell covers (a cheap box filter)
    const x0 = Math.floor(x / s), x1 = Math.max(x0 + 1, Math.floor((x + 1) / s)), y0 = Math.floor(y / s), y1 = Math.max(y0 + 1, Math.floor((y + 1) / s));
    let r = 0, g = 0, b = 0, n = 0;
    for (let yy = y0; yy < Math.min(px.height, y1); yy += 2) for (let xx = x0; xx < Math.min(px.width, x1); xx += 2) {
      const i = (yy * px.width + xx) * 4; r += px.data[i]; g += px.data[i + 1]; b += px.data[i + 2]; n++;
    }
    const l = srgbToLab([r / n / 255, g / n / 255, b / n / 255]);
    lab.set(l, (y * w + x) * 3);
  }
  return { lab, w, h };
}

/**
 * Label each cell of a small copy of the picture. Rules, in order:
 * sky (blue or bright and pale, in the upper part), greenery (green hue),
 * skin (the skin hue band, moderate colour), hair (dark, or strongly coloured
 * warm, next to skin), everything else.
 */
export function segment(px: Pixels): { labels: Uint8Array; w: number; h: number; lab: Float32Array } {
  const { lab, w, h } = smallLab(px);
  const labels = new Uint8Array(w * h).fill(REGIONS.indexOf("other"));
  const SKY = REGIONS.indexOf("sky"), GREEN = REGIONS.indexOf("green"), SKIN = REGIONS.indexOf("skin"), HAIR = REGIONS.indexOf("hair");
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const k = y * w + x, L = lab[k * 3], a = lab[k * 3 + 1], b = lab[k * 3 + 2];
    const C = Math.hypot(a, b), hue = hueOf(a, b), top = y / h;
    if (top < 0.6 && ((b < -6 && L > 40 && hue > 200 && hue < 290) || (L > 82 && C < 8 && top < 0.4))) labels[k] = SKY;
    else if (hue > 95 && hue < 175 && C > 7 && a < -2) labels[k] = GREEN;
    else if (hue > 25 && hue < 80 && C > 7 && C < 48 && L > 12 && L < 90 && a > 3) labels[k] = SKIN;
  }
  // Hair: dark or strongly coloured warm cells near skin (within ~6% of the picture), above or beside it
  const reach = Math.max(2, Math.round(Math.max(w, h) * 0.06));
  const near = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (labels[y * w + x] === SKIN)
    for (let dy = -reach; dy <= Math.round(reach / 3); dy++) for (let dx = -reach; dx <= reach; dx++) {
      const yy = y + dy, xx = x + dx;
      if (yy >= 0 && yy < h && xx >= 0 && xx < w) near[yy * w + xx] = 1;
    }
  for (let k = 0; k < w * h; k++) {
    if (!near[k] || labels[k] === SKIN || labels[k] === SKY) continue;
    const L = lab[k * 3], a = lab[k * 3 + 1], b = lab[k * 3 + 2], C = Math.hypot(a, b), hue = hueOf(a, b);
    if ((L < 32 && C < 22) || (hue > 20 && hue < 75 && C >= 40 && L < 70)) labels[k] = HAIR;
  }
  return { labels, w, h, lab };
}

function statsFor(lab: Float32Array, labels: Uint8Array, r: number): RegionStat | undefined {
  let n = 0; const sum = [0, 0, 0], sq = [0, 0, 0];
  for (let k = 0; k < labels.length; k++) if (labels[k] === r) {
    for (let j = 0; j < 3; j++) { const v = lab[k * 3 + j]; sum[j] += v; sq[j] += v * v; }
    n++;
  }
  const share = n / labels.length;
  if (share < MIN_SHARE) return undefined;
  const mean = sum.map(v => v / n) as Vec3;
  const std = sq.map((v, j) => Math.sqrt(Math.max(1e-6, v / n - mean[j] * mean[j]))) as Vec3;
  return { share, mean, std, chroma: Math.hypot(mean[1], mean[2]), hue: hueOf(mean[1], mean[2]) };
}

/** Measure a picture's regions (for a reference, or for the photo being matched). */
export function measureRegions(px: Pixels): RegionProfile {
  const { labels, lab } = segment(px);
  const out: RegionProfile = {};
  REGIONS.forEach((r, i) => { const s = statsFor(lab, labels, i); if (s) out[r] = s; });
  return out;
}

/** Combine several references' regions, weighted by how much of each picture the region covers. */
export function combineRegions(ps: RegionProfile[]): RegionProfile {
  const out: RegionProfile = {};
  for (const r of REGIONS) {
    const have = ps.map(p => p[r]).filter((s): s is RegionStat => !!s);
    if (!have.length) continue;
    const wsum = have.reduce((s, x) => s + x.share, 0);
    const mean = [0, 1, 2].map(j => have.reduce((s, x) => s + x.mean[j] * x.share, 0) / wsum) as Vec3;
    const std = [0, 1, 2].map(j => have.reduce((s, x) => s + x.std[j] * x.share, 0) / wsum) as Vec3;
    out[r] = { share: wsum / ps.length, mean, std, chroma: Math.hypot(mean[1], mean[2]), hue: hueOf(mean[1], mean[2]) };
  }
  return out;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** How one region of the photo moves toward the reference's, as a per-pixel Lab map. */
interface RegionMove { r: Region; map: (l: Vec3) => Vec3 }

function regionMove(r: Region, from: RegionStat, to: RegionStat): RegionMove {
  if (r === "skin") {
    // Skin tones differ between people, so only the grade's tint travels: the hue
    // of skin (close to the same for every tone when ungraded) and a little colour.
    // Brightness stays the person's own.
    const dh = clamp(to.hue - from.hue, -8, 8) * (Math.PI / 180);
    const cr = clamp(to.chroma / Math.max(1, from.chroma), 0.88, 1.12);
    const cos = Math.cos(dh), sin = Math.sin(dh);
    return { r, map: ([L, a, b]) => [L, (a * cos - b * sin) * cr, (a * sin + b * cos) * cr] };
  }
  if (r === "hair") {
    // Hair colour varies most of all: keep it, only follow the grade's overall darkness a little.
    const dL = clamp(to.mean[0] - from.mean[0], -4, 4) * 0.5;
    return { r, map: ([L, a, b]) => [L + dL, a, b] };
  }
  // Sky, greenery and the rest: like skin, only the grade's tint travels (a hue turn and a
  // little colour). Their brightness and spread belong to the scene, not the grade: a
  // reference's sunlit trees say nothing about a photo's shaded ones.
  const lim = r === "other" ? 4 : 10;
  const neutral = r === "other";
  if (neutral) {
    // Near-greys carry a grade's cast directly: shift a and b, a little
    const da = clamp(to.mean[1] - from.mean[1], -lim, lim) * 0.5, db = clamp(to.mean[2] - from.mean[2], -lim, lim) * 0.5;
    return { r, map: ([L, a, b]) => [L, a + da, b + db] };
  }
  const dh = clamp(to.hue - from.hue, -lim, lim) * (Math.PI / 180);
  const cr = clamp(to.chroma / Math.max(1, from.chroma), 0.85, 1.15);
  const cos = Math.cos(dh), sin = Math.sin(dh);
  return { r, map: ([L, a, b]) => [L, (a * cos - b * sin) * cr, (a * sin + b * cos) * cr] };
}

/** Soft masks (0..1 per region per cell) from the hard labels, with a small blur so region edges don't show. */
function softMasks(labels: Uint8Array, w: number, h: number): Float32Array[] {
  const rad = Math.max(1, Math.round(Math.max(w, h) * 0.02));
  return REGIONS.map((_, r) => {
    const m = new Float32Array(w * h);
    for (let k = 0; k < m.length; k++) m[k] = labels[k] === r ? 1 : 0;
    const tmp = new Float32Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      let s = 0, n = 0;
      for (let d = -rad; d <= rad; d++) { const xx = x + d; if (xx >= 0 && xx < w) { s += m[y * w + xx]; n++; } }
      tmp[y * w + x] = s / n;
    }
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      let s = 0, n = 0;
      for (let d = -rad; d <= rad; d++) { const yy = y + d; if (yy >= 0 && yy < h) { s += tmp[yy * w + x]; n++; } }
      m[y * w + x] = s / n;
    }
    return m;
  });
}

const sample = (m: Float32Array, w: number, h: number, fx: number, fy: number) => {
  const x = clamp(fx * w - 0.5, 0, w - 1), y = clamp(fy * h - 0.5, 0, h - 1);
  const x0 = Math.floor(x), y0 = Math.floor(y), x1 = Math.min(w - 1, x0 + 1), y1 = Math.min(h - 1, y0 + 1), tx = x - x0, ty = y - y0;
  return (m[y0 * w + x0] * (1 - tx) + m[y0 * w + x1] * tx) * (1 - ty) + (m[y1 * w + x0] * (1 - tx) + m[y1 * w + x1] * tx) * ty;
};

/**
 * Match a photo to a reference, region by region.
 * `base` is the photo after the global look (Look Lab's LUT), or the photo itself;
 * each region of it is then moved toward the reference's region. `original` is
 * the untouched photo, for Amount (0 = original) and for the skin guard.
 */
export function regionMatch(original: Pixels, base: Pixels, ref: RegionProfile, opts: RegionMatchOptions = DEFAULT_REGION_OPTIONS): Uint8ClampedArray {
  const seg = segment(original);
  const masks = softMasks(seg.labels, seg.w, seg.h);
  const baseRegions = measureRegions(base);
  const moves: (RegionMove | null)[] = REGIONS.map(r => {
    const s = opts.regions[r];
    const from = baseRegions[r], to = ref[r];
    return s.on && s.strength > 0 && from && to ? regionMove(r, from, to) : null;
  });
  const out = new Uint8ClampedArray(original.data.length);
  const { width: W, height: H } = original;
  const amount = clamp(opts.amount, 0, 1);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = (y * W + x) * 4;
    const o: Vec3 = [original.data[i] / 255, original.data[i + 1] / 255, original.data[i + 2] / 255];
    const bLab = srgbToLab([base.data[i] / 255, base.data[i + 1] / 255, base.data[i + 2] / 255]);
    const oLab = srgbToLab(o);
    const fx = (x + 0.5) / W, fy = (y + 0.5) / H;
    // Each region's version of this pixel, blended by how much the pixel belongs to it
    let sw = 0, L = 0, A = 0, B = 0;
    for (let r = 0; r < REGIONS.length; r++) {
      const w = sample(masks[r], seg.w, seg.h, fx, fy);
      if (w < 0.01) continue;
      const setting = opts.regions[REGIONS[r]];
      let t: Vec3;
      if (!setting.on) t = oLab; // a region switched off keeps the untouched photo
      else {
        const mv = moves[r];
        t = mv ? mv.map(bLab) : [bLab[0], bLab[1], bLab[2]];
        // Skin guard: no more colour on skin than the original had, plus a little
        if (REGIONS[r] === "skin") {
          const cMax = Math.max(Math.hypot(oLab[1], oLab[2]) * 1.15, 4), c = Math.hypot(t[1], t[2]);
          if (c > cMax) { t[1] *= cMax / c; t[2] *= cMax / c; }
        }
        // Strength below 1 blends this region back toward the untouched photo
        const st = clamp(setting.strength, 0, 1);
        if (st < 1) t = [oLab[0] + (t[0] - oLab[0]) * st, oLab[1] + (t[1] - oLab[1]) * st, oLab[2] + (t[2] - oLab[2]) * st];
      }
      sw += w; L += t[0] * w; A += t[1] * w; B += t[2] * w;
    }
    if (sw > 0) { L /= sw; A /= sw; B /= sw; } else { L = bLab[0]; A = bLab[1]; B = bLab[2]; }
    const res = labToSrgb([clamp(L, 0, 100), A, B]);
    for (let j = 0; j < 3; j++) out[i + j] = Math.round(clamp(o[j] + (res[j] - o[j]) * amount, 0, 1) * 255);
    out[i + 3] = original.data[i + 3];
  }
  return out;
}
