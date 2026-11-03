/**
 * Look Analyzer: read a complete look (colour and texture) from finished
 * reference photos, pixel by pixel, and rebuild it for any photo or clip.
 *
 * Colour is measured in CIELAB and rebuilt as one 3D LUT:
 *  - tone: the reference's lightness distribution (deep blacks, print-like whites)
 *    by quantile matching, smoothed and kept monotonic
 *  - colour: how each family of colours (skies, foliage, skin, reds...) sits in
 *    hue and chroma, matched family by family around the hue wheel, with neutrals
 *    and skin protected
 *  - split tone: the tint of near-neutral shadows, midtones and highlights
 * Texture (grain, softness, vignette) is measured too and becomes editor
 * settings; it is spatial, so it lives in the renderer, not in the LUT.
 *
 * Everything here is plain TypeScript on RGBA pixels, so it runs the same in
 * the browser and in tests.
 */
import { labToSrgb, srgbToLab, type CustomLut, type Vec3 } from "./pipeline";

export interface Pixels { data: Uint8ClampedArray; width: number; height: number }

/** Colour families the analyzer matches between source and reference. */
const FAMILIES = [
  { id: "red", lo: 345, hi: 35, maxShift: 12, minRatio: 0.6, maxRatio: 1.4 },
  { id: "skin", lo: 35, hi: 75, maxShift: 8, minRatio: 0.75, maxRatio: 1.25 },
  { id: "yellow", lo: 75, hi: 105, maxShift: 20, minRatio: 0.5, maxRatio: 1.4 },
  { id: "green", lo: 105, hi: 175, maxShift: 35, minRatio: 0.45, maxRatio: 1.4 },
  { id: "blue", lo: 175, hi: 310, maxShift: 60, minRatio: 0.4, maxRatio: 1.4 },
  { id: "magenta", lo: 310, hi: 345, maxShift: 25, minRatio: 0.5, maxRatio: 1.4 },
] as const;
type FamilyId = typeof FAMILIES[number]["id"];

export interface FamilyStat { share: number; hue: number; chroma: number }
export interface TextureStat {
  /** Fine-grain noise, std of the finest detail in the flattest areas (0–1 scale). */
  grain: number;
  /** Correlation of neighbouring grain values: bigger grain, higher. */
  grainCorr: number;
  /** Mean |laplacian| of luminance at the analysis size (×255): how crisp the detail is. */
  detail: number;
  /** Corner-to-centre brightness (linear) along the top and bottom bands; 1 = no vignette. */
  vignette: number;
}
export interface LookProfile {
  /** L* at 101 evenly spaced quantiles (0th to 100th percentile). */
  lq: number[];
  /** a*, b* of near-neutral pixels in shadows, midtones and highlights (null when too few). */
  zones: [Vec3 | null, Vec3 | null, Vec3 | null];
  /** Mean chroma of pixels in shadows, midtones and highlights. */
  bandChroma: [number, number, number];
  families: Partial<Record<FamilyId, FamilyStat>>;
  chroma: number;
  texture: TextureStat;
}

/** Long edge the texture is measured at, so grain and softness compare across photo sizes. */
export const ANALYSIS_EDGE = 1600;

const deg = (r: number) => (r * 180) / Math.PI;
const wrap = (h: number) => ((h % 360) + 360) % 360;
const hueDiff = (a: number, b: number) => ((a - b + 540) % 360) - 180; // a − b in (−180, 180]
const inFamily = (h: number, lo: number, hi: number) => (lo < hi ? h >= lo && h < hi : h >= lo || h < hi);
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const smoothstep = (e0: number, e1: number, x: number) => { const t = clamp((x - e0) / (e1 - e0), 0, 1); return t * t * (3 - 2 * t); };

// ---------------------------------------------------------------- measuring

/**
 * Measure one image. `map` converts a pixel to the colour the look's LUT will
 * receive (for the user's photo: the Lab's neutral development); references are
 * finished images and need none.
 */
export function measure(img: Pixels, map?: (c: Vec3) => Vec3): LookProfile {
  const { data, width: w, height: h } = img, n = w * h;
  const step = Math.max(1, Math.floor(n / 120000));
  const Ls: number[] = [];
  const zoneAcc = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
  const bandAcc = [[0, 0], [0, 0], [0, 0]];
  const fam: Record<string, { n: number; sx: number; sy: number; cs: number[] }> = {};
  let chromaSum = 0, k = 0;
  const memo = new Map<number, Vec3>();
  for (let i = 0; i < n; i += step) {
    // alpha 0 marks pixels to ignore (letterbox bars, film borders, overlays)
    if (data[i * 4 + 3] === 0) continue;
    const r = data[i * 4], g = data[i * 4 + 1], b = data[i * 4 + 2];
    const key = (r << 16) | (g << 8) | b;
    let lab = memo.get(key);
    if (!lab) {
      let c: Vec3 = [r / 255, g / 255, b / 255];
      if (map) c = map(c);
      lab = srgbToLab(c); memo.set(key, lab);
    }
    const [L, A, B] = lab, C = Math.hypot(A, B);
    Ls.push(L); chromaSum += C; k++;
    const band = L < 25 ? 0 : L < 70 ? 1 : 2;
    bandAcc[band][0] += C; bandAcc[band][1]++;
    // Near-neutral tint by zone (the split tone). Strict chroma limit so a blue
    // sky or a red sign isn't mistaken for toning.
    if (C < 12) {
      const z = L < 25 ? 0 : L >= 35 && L < 65 ? 1 : L >= 75 ? 2 : -1;
      if (z >= 0) { zoneAcc[z][0] += A; zoneAcc[z][1] += B; zoneAcc[z][2]++; }
    }
    if (C > 8 && L > 8 && L < 97) {
      const hue = wrap(deg(Math.atan2(B, A)));
      for (const f of FAMILIES) if (inFamily(hue, f.lo, f.hi)) {
        const s = (fam[f.id] ??= { n: 0, sx: 0, sy: 0, cs: [] });
        // Hue averaged as a direction, weighted by chroma so washed-out pixels count less
        s.n++; s.sx += Math.cos((hue * Math.PI) / 180) * C; s.sy += Math.sin((hue * Math.PI) / 180) * C;
        if (s.cs.length < 20000) s.cs.push(C);
        break;
      }
    }
  }
  Ls.sort((a, b) => a - b);
  const lq = Array.from({ length: 101 }, (_, q) => Ls[Math.min(Ls.length - 1, Math.round((q / 100) * (Ls.length - 1)))]);
  const families: LookProfile["families"] = {};
  for (const f of FAMILIES) {
    const s = fam[f.id]; if (!s || s.n / k < 0.003) continue;
    s.cs.sort((a, b) => a - b);
    families[f.id] = { share: s.n / k, hue: wrap(deg(Math.atan2(s.sy, s.sx))), chroma: s.cs[Math.floor(s.cs.length * 0.6)] };
  }
  const minZone = Math.max(30, k * 0.004);
  return {
    lq,
    zones: zoneAcc.map(z => (z[2] >= minZone ? [z[0] / z[2], z[1] / z[2], z[2] / k] as Vec3 : null)) as LookProfile["zones"],
    bandChroma: bandAcc.map(([s, c]) => (c ? s / c : 0)) as [number, number, number],
    families, chroma: chromaSum / k,
    texture: measureTexture(img),
  };
}

/** Texture measured on display luminance at the given size (callers decode at ANALYSIS_EDGE). */
export function measureTexture(img: Pixels): TextureStat {
  const { data, width: w, height: h } = img;
  const Y = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) Y[i] = (0.2126 * data[i * 4] + 0.7152 * data[i * 4 + 1] + 0.0722 * data[i * 4 + 2]) / 255;
  // Detail: mean |laplacian|
  let lap = 0, nl = 0;
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x;
    lap += Math.abs(4 * Y[i] - Y[i - 1] - Y[i + 1] - Y[i - w] - Y[i + w]); nl++;
  }
  // Grain: in 16×16 blocks, residual from a 3×3 mean; keep the flattest blocks
  // (least structure at a coarser scale) and take a robust spread of the residual.
  const B = 16, blocks: { flat: number; res: number[] }[] = [];
  for (let by = 1; by + B < h - 1; by += B) for (let bx = 1; bx + B < w - 1; bx += B) {
    const res: number[] = []; let gsum = 0, mean = 0;
    for (let y = by; y < by + B; y++) for (let x = bx; x < bx + B; x++) {
      const i = y * w + x;
      const m3 = (Y[i - w - 1] + Y[i - w] + Y[i - w + 1] + Y[i - 1] + Y[i] + Y[i + 1] + Y[i + w - 1] + Y[i + w] + Y[i + w + 1]) / 9;
      res.push(Y[i] - m3); mean += m3;
      gsum += Math.abs(Y[i + 1] + Y[i + w + 1] - Y[i - 1] - Y[i + w - 1]) + Math.abs(Y[i + w] + Y[i + w + 1] - Y[i - w] - Y[i - w + 1]);
    }
    mean /= B * B;
    if (mean < 0.04 || mean > 0.96) continue; // clipped areas carry no grain information
    blocks.push({ flat: gsum, res });
  }
  blocks.sort((a, b) => a.flat - b.flat);
  const flat = blocks.slice(0, Math.max(4, Math.floor(blocks.length * 0.15)));
  // Mean absolute residual (× 1.2533 = std for Gaussian noise): continuous even
  // on 8-bit JPEGs, where a median would snap to quantisation steps
  let abs = 0, na = 0, c0 = 0, c1 = 0;
  for (const b of flat) {
    for (let i = 0; i < b.res.length; i++) {
      abs += Math.abs(b.res[i]); na++;
      if (i % B !== B - 1) { c0 += b.res[i] * b.res[i]; c1 += b.res[i] * b.res[i + 1]; }
    }
  }
  const grain = na ? (abs / na) * 1.2533 : 0;
  // Vignette: corners against the centre of the same top and bottom bands, so
  // sky-against-sky and street-against-street are compared, not sky against street.
  const lin = (v: number) => (v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4));
  const band = (y0: number, y1: number) => {
    let cs = 0, cn = 0, ms = 0, mn = 0;
    for (let y = Math.floor(y0 * h); y < Math.floor(y1 * h); y++) for (let x = 0; x < w; x++) {
      const fx = x / w, v = lin(Y[y * w + x]);
      if (fx < 0.12 || fx > 0.88) { cs += v; cn++; } else if (fx > 0.38 && fx < 0.62) { ms += v; mn++; }
    }
    return cn && mn && ms > 0 ? (cs / cn) / (ms / mn) : 1;
  };
  const vignette = Math.sqrt(clamp(band(0, 0.12), 0.02, 2) * clamp(band(0.88, 1), 0.02, 2));
  return { grain, grainCorr: c0 > 0 ? c1 / c0 : 0, detail: nl ? (lap / nl) * 255 : 0, vignette };
}

/** Pool several references into one profile (quantile functions averaged, families weighted by presence). */
export function combine(ps: LookProfile[], weights?: number[]): LookProfile {
  const wts = weights ?? ps.map(() => 1), W = wts.reduce((a, b) => a + b, 0);
  const lq = Array.from({ length: 101 }, (_, q) => ps.reduce((s, p, i) => s + p.lq[q] * wts[i], 0) / W);
  const zones = [0, 1, 2].map(z => {
    let a = 0, b = 0, ww = 0;
    ps.forEach((p, i) => { const v = p.zones[z]; if (v) { const x = wts[i] * Math.sqrt(v[2]); a += v[0] * x; b += v[1] * x; ww += x; } });
    return ww ? [a / ww, b / ww, 1] as Vec3 : null;
  }) as LookProfile["zones"];
  const families: LookProfile["families"] = {};
  for (const f of FAMILIES) {
    let sx = 0, sy = 0, cs = 0, sh = 0, ww = 0;
    ps.forEach((p, i) => {
      const s = p.families[f.id]; if (!s) return;
      // sqrt(share): a frame-filling billboard counts, but doesn't drown out the other references
      const x = wts[i] * Math.sqrt(s.share);
      sx += Math.cos((s.hue * Math.PI) / 180) * x; sy += Math.sin((s.hue * Math.PI) / 180) * x; cs += s.chroma * x; sh += s.share * wts[i]; ww += x;
    });
    if (ww) families[f.id] = { share: sh / W, hue: wrap(deg(Math.atan2(sy, sx))), chroma: cs / ww };
  }
  const avg = (get: (p: LookProfile) => number) => ps.reduce((s, p, i) => s + get(p) * wts[i], 0) / W;
  const med = (get: (p: LookProfile) => number) => { const v = ps.map(get).sort((a, b) => a - b); return v.length % 2 ? v[(v.length - 1) / 2] : (v[v.length / 2 - 1] + v[v.length / 2]) / 2; };
  return {
    lq, zones, families,
    bandChroma: [0, 1, 2].map(b => avg(p => p.bandChroma[b])) as [number, number, number],
    chroma: avg(p => p.chroma),
    texture: { grain: med(p => p.texture.grain), grainCorr: med(p => p.texture.grainCorr), detail: med(p => p.texture.detail), vignette: med(p => p.texture.vignette) },
  };
}

/** Linear blend of two profiles (used to mix the user's photo with a typical-photo prior). */
export function blendProfiles(a: LookProfile, b: LookProfile, t: number): LookProfile {
  return combine([a, b], [1 - t, t]);
}

/**
 * A typical phone photo as the Lab's neutral development hands it to a custom
 * LUT, measured from a spread of everyday shots (city day, night, portrait).
 * Used so a look built from references alone still works on other photos.
 */
export const TYPICAL_SOURCE: LookProfile = {
  lq: [0.9, 3.6, 4.5, 5.5, 6.5, 7.6, 8.7, 9.7, 10.7, 11.6, 12.6, 13.6, 14.5, 15.4, 16.3, 17.2, 18.1, 18.9, 19.6, 20.4, 21.2, 22, 22.7, 23.3, 23.9, 24.4, 24.9, 25.4, 26, 26.6, 27.1, 27.7, 28.4, 29.1, 29.7, 30.3, 30.9, 31.4, 31.9, 32.5, 33.1, 33.9, 34.6, 35.3, 36.1, 36.8, 37.6, 38.3, 39.1, 39.9, 40.6, 41.3, 42, 42.9, 43.7, 44.7, 45.7, 46.8, 47.8, 48.8, 49.3, 49.9, 50.4, 50.9, 51.4, 51.9, 52.5, 53, 53.4, 53.8, 54.2, 54.6, 54.9, 55.3, 55.7, 56.1, 56.5, 57, 57.4, 57.9, 58.4, 58.9, 59.5, 60.2, 61.1, 62.2, 63.1, 64.1, 65.2, 66.3, 67.4, 68.8, 70.5, 72.3, 74.5, 77.4, 80.2, 82.5, 84.2, 85.7, 89.4],
  zones: [[0.9, 1.1, 1], [0.3, 0.8, 1], [-0.7, 0.4, 1]],
  bandChroma: [6.1, 17.8, 13.7],
  families: {
    red: { share: 0.082, hue: 19, chroma: 34.4 }, skin: { share: 0.032, hue: 59, chroma: 22.3 }, yellow: { share: 0.101, hue: 89, chroma: 14.9 },
    green: { share: 0.013, hue: 128, chroma: 15.1 }, blue: { share: 0.144, hue: 264, chroma: 33.4 }, magenta: { share: 0.003, hue: 340, chroma: 18.8 },
  },
  chroma: 11.4,
  texture: { grain: 0.0018, grainCorr: 0.2054, detail: 18.16, vignette: 1.0 },
};

// ---------------------------------------------------------------- building

export interface LookStrengths { tone: number; color: number; split: number; texture: number }
export const DEFAULT_STRENGTHS: LookStrengths = { tone: 1, color: 1, split: 1, texture: 1 };

export interface Analysis {
  lut: CustomLut;
  texture: { grain: number; grainSize: number; vignette: number; softness: number };
  /** Plain-words summary of what was found. */
  traits: string[];
}

/** Interpolate y at x on a monotonic table. */
function interp(xs: number[], ys: number[], x: number) {
  if (x <= xs[0]) return ys[0] + (x - xs[0]);
  const last = xs.length - 1;
  if (x >= xs[last]) return ys[last] + (x - xs[last]) * 0.5;
  let lo = 0, hi = last;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (xs[m] <= x) lo = m; else hi = m; }
  const t = xs[hi] > xs[lo] ? (x - xs[lo]) / (xs[hi] - xs[lo]) : 0;
  return ys[lo] + (ys[hi] - ys[lo]) * t;
}

/** Tone curve L* → L* by quantile matching, smoothed, monotonic, with gentle slopes. */
export function toneCurve(src: LookProfile, ref: LookProfile): (L: number) => number {
  // Unique, increasing source quantiles
  const xs: number[] = [], ys: number[] = [];
  for (let q = 0; q <= 100; q++) {
    const x = src.lq[q];
    // Black and white points, toe and shoulder are the rendering: transfer them
    // fully. The middle of a histogram is mostly what's in the frame (a dark
    // backdrop, a bright sky), so it moves only part of the way.
    let w = q <= 5 || q >= 95 ? 1 : 0.6 + 0.4 * Math.max(smoothstep(25, 5, q), smoothstep(75, 95, q));
    // References with no bright highlights (low-key scenes) say nothing about how
    // whites render, so the top end follows them only as far as they reach
    if (q > 80) w *= smoothstep(72, 92, ref.lq[99]);
    let y = x + (ref.lq[q] - x) * w;
    // A look reshapes tone; it shouldn't relight the scene: bounded change, and
    // shadows never crushed below 75% of where they were
    y = clamp(y, x - 10, x + 10);
    if (x < 35) y = Math.max(y, x * 0.75);
    if (xs.length && x <= xs[xs.length - 1] + 0.05) { ys[ys.length - 1] = (ys[ys.length - 1] + y) / 2; continue; }
    xs.push(x); ys.push(y);
  }
  // Anchor the ends: pure black stays near the reference's black, white goes to its white ceiling
  if (xs[0] > 0) { xs.unshift(0); ys.unshift(Math.max(0, ref.lq[0] - 1)); }
  if (xs[xs.length - 1] < 100) { xs.push(100); ys.push(Math.min(100, ref.lq[100] + 2)); }
  // Sample on an even grid, smooth, then enforce monotonic with bounded slope
  const N = 101, grid = Array.from({ length: N }, (_, i) => interp(xs, ys, i));
  const sm = grid.map((_, i) => {
    let s = 0, ws = 0;
    for (let d = -6; d <= 6; d++) { const j = clamp(i + d, 0, N - 1), wt = Math.exp(-(d * d) / 18); s += grid[j] * wt; ws += wt; }
    return s / ws;
  });
  for (let i = 1; i < N; i++) sm[i] = clamp(sm[i], sm[i - 1] + 0.25, sm[i - 1] + 2.6);
  return (L: number) => {
    const x = clamp(L, 0, 100), i = Math.min(N - 2, Math.floor(x)), t = x - i;
    return sm[i] + (sm[i + 1] - sm[i]) * t;
  };
}

/**
 * Build the look: a 33³ LUT (input = the Lab's neutral development) plus
 * texture settings. `src` is the user's photo (or TYPICAL_SOURCE), `ref` the
 * pooled references.
 */
export function buildLook(src: LookProfile, ref: LookProfile, title: string, st: LookStrengths = DEFAULT_STRENGTHS, size = 33): Analysis {
  const tone = toneCurve(src, ref);
  // Keep the overall brightness from swinging too far: references shot at night
  // shouldn't turn a daylight photo into night (and vice versa)
  const medShift = tone(src.lq[50]) - src.lq[50];
  const limit = 8, toneFix = Math.abs(medShift) > limit ? (Math.sign(medShift) * limit - medShift) : 0;

  // Family anchors: hue shift and chroma ratio from source to reference
  // Rendering, not content: a family only teaches its hue and saturation in
  // proportion to how much it appears in BOTH the references and the source, and
  // a family that dominates the references (a red backdrop, a blue wall) is
  // capped so its saturation isn't pushed onto every photo.
  const presence = (f: typeof FAMILIES[number]) => {
    const s = src.families[f.id], r = ref.families[f.id];
    return s && r ? smoothstep(0.004, 0.04, Math.min(s.share, r.share)) : 0;
  };
  const dominance = (f: typeof FAMILIES[number]) => smoothstep(0.08, 0.25, ref.families[f.id]?.share ?? 0);
  // Very saturated colours in a reference are objects (paint, backdrops, neon),
  // whose hue is their own; rendering shows in moderately saturated colours
  const objectLike = (f: typeof FAMILIES[number]) => smoothstep(38, 58, ref.families[f.id]?.chroma ?? 0);
  // Global saturation response from the families both sides share (geometric
  // mean, weighted), not from the references' overall chroma, which mostly
  // reflects how colourful the scene was.
  let lr = 0, lw = 0;
  for (const f of FAMILIES) {
    const s = src.families[f.id], r = ref.families[f.id]; if (!s || !r) continue;
    const w = presence(f) * (1 - 0.7 * dominance(f)); if (w <= 0) continue;
    lr += Math.log(clamp(r.chroma / Math.max(4, s.chroma), 0.4, 1.6)) * w * (1 - 0.8 * objectLike(f)); lw += w * (1 - 0.8 * objectLike(f));
  }
  const chromaRatio = clamp(ref.chroma / Math.max(1, src.chroma), 0.6, 1.25);
  const globalRatio = lw > 0.3 ? clamp(Math.exp(lr / lw), 0.5, 1.25) : chromaRatio;
  const anchors = FAMILIES.map(f => {
    const s = src.families[f.id] ?? TYPICAL_SOURCE.families[f.id]!, r = ref.families[f.id];
    if (!r) return { hue: s.hue, shift: 0, ratio: globalRatio };
    const pw = presence(f), dom = dominance(f), obj = objectLike(f);
    const raw = Math.min(clamp(r.chroma / Math.max(4, s.chroma), f.minRatio, f.maxRatio), 1.25);
    const capped = Math.min(raw, 1 + (raw - 1) * (1 - Math.max(dom, obj)));
    const ratio = globalRatio + (capped - globalRatio) * pw;
    return { hue: s.hue, shift: clamp(hueDiff(r.hue, s.hue), -f.maxShift, f.maxShift) * pw * (1 - dom) * (1 - obj), ratio };
  });
  const atHue = (h: number) => {
    let ws = 0, sh = 0, ra = 0;
    for (const a of anchors) { const d = hueDiff(h, a.hue), w = Math.exp(-(d * d) / (2 * 28 * 28)) + 1e-4; ws += w; sh += a.shift * w; ra += a.ratio * w; }
    return { shift: sh / ws, ratio: ra / ws };
  };
  // Chroma shape across lightness (e.g. shadows more muted than mids), relative to the global ratio
  const bandRel = [0, 1, 2].map(b => clamp((ref.bandChroma[b] / Math.max(2, src.bandChroma[b])) / globalRatio, 0.7, 1.3));
  const bandAt = (L: number) => (L < 25 ? bandRel[0] : L < 45 ? bandRel[0] + (bandRel[1] - bandRel[0]) * ((L - 25) / 20) : L < 70 ? bandRel[1] : L < 85 ? bandRel[1] + (bandRel[2] - bandRel[1]) * ((L - 70) / 15) : bandRel[2]);
  // Split tone: reference zone tints relative to the source's, limited
  const zd = [0, 1, 2].map(z => {
    const r = ref.zones[z], s = src.zones[z] ?? TYPICAL_SOURCE.zones[z];
    return r && s ? [clamp(r[0] - s[0], -14, 14), clamp(r[1] - s[1], -14, 14)] : [0, 0];
  });
  const tintAt = (L: number) => {
    const w0 = 1 - smoothstep(15, 40, L), w2 = smoothstep(60, 85, L), w1 = Math.max(0, 1 - w0 - w2);
    return [zd[0][0] * w0 + zd[1][0] * w1 + zd[2][0] * w2, zd[0][1] * w0 + zd[1][1] * w1 + zd[2][1] * w2];
  };

  const data = new Float32Array(size ** 3 * 3), s1 = 1 / (size - 1);
  let i = 0;
  for (let b = 0; b < size; b++) for (let g = 0; g < size; g++) for (let r = 0; r < size; r++) {
    const [L, A, B] = srgbToLab([r * s1, g * s1, b * s1]);
    // Tone
    const Lt = clamp(tone(L) + toneFix * smoothstep(5, 50, L) * (1 - smoothstep(50, 95, L)) * 2, 0, 100);
    const L2 = L + (Lt - L) * st.tone;
    // Darkening a colour shouldn't make it look more saturated (and vice versa)
    const cTone = Math.pow(clamp((L2 + 6) / (L + 6), 0.45, 1.3), 0.6);
    let C = Math.hypot(A, B), h = wrap(deg(Math.atan2(B, A)));
    // Colour families, faded out toward neutral so greys don't pick up a hue
    const wc = smoothstep(3, 14, C) * st.color;
    const fam = atHue(h);
    h = wrap(h + fam.shift * wc);
    C = C * cTone * clamp(1 + (fam.ratio * bandAt(L2) - 1) * wc, 0.4, 1.35);
    let a = C * Math.cos((h * Math.PI) / 180), bb = C * Math.sin((h * Math.PI) / 180);
    // Split tone, slightly weaker on strong colours
    const tint = tintAt(L2), wt = st.split * 0.85 * (1 - 0.5 * smoothstep(15, 45, C));
    a += tint[0] * wt; bb += tint[1] * wt;
    const out = fitGamut([L2, a, bb]);
    data[i++] = out[0]; data[i++] = out[1]; data[i++] = out[2];
  }

  const texture = textureSettings(src.texture, ref.texture, st.texture);
  return { lut: { size, data, title }, texture, traits: describe(src, ref, tone, anchors, zd, texture) };
}

/** Lab → sRGB, pulling chroma in (keeping lightness and hue) until the colour fits. */
function fitGamut(lab: Vec3): Vec3 {
  let o = labToSrgb(lab);
  if (o.every(v => v >= -1e-4 && v <= 1 + 1e-4)) return o.map(v => clamp(v, 0, 1)) as Vec3;
  let lo = 0, hi = 1;
  for (let k = 0; k < 14; k++) {
    const m = (lo + hi) / 2, t = labToSrgb([lab[0], lab[1] * m, lab[2] * m]);
    if (t.every(v => v >= -1e-4 && v <= 1 + 1e-4)) lo = m; else hi = m;
  }
  o = labToSrgb([lab[0], lab[1] * lo, lab[2] * lo]);
  return o.map(v => clamp(v, 0, 1)) as Vec3;
}

// ---------------------------------------------------------------- texture

/**
 * Renderer settings that reproduce the reference texture on top of the
 * source's own. Calibrated against the renderer at ANALYSIS_EDGE.
 */
export function textureSettings(src: TextureStat, ref: TextureStat, strength: number) {
  // Grain: size from how correlated neighbouring grain values are, then the amount
  // that adds the reference's noise on top of the source's own (noise adds in quadrature)
  const grainSize = clamp(1 + (ref.grainCorr - GRAIN_CORR_AT_1) / GRAIN_CORR_PER_SIZE, 0.8, 2.2);
  const extra = Math.sqrt(Math.max(0, ref.grain * ref.grain - src.grain * src.grain));
  const grain = clamp(extra / grainPerUnit(grainSize), 0, 0.8) * strength;
  // Softness: how much detail the reference keeps relative to the source
  const ratio = clamp(ref.detail / Math.max(0.5, src.detail), 0.15, 1);
  const softness = clamp(softnessFor(ratio), 0, 1) * strength;
  // Vignette: extra corner darkening relative to the source's own
  const vr = clamp(ref.vignette / Math.max(0.05, src.vignette), 0.05, 1);
  const vignette = clamp(vignetteFor(vr), 0, 1) * strength;
  return { grain: round2(grain), grainSize: round2(grainSize), vignette: round2(vignette), softness: round2(softness) };
}
const round2 = (v: number) => Math.round(v * 100) / 100;

// Calibration of the renderer's texture (see the renderer's softness, vignette and grain):
// measured by rendering flat and detailed test images at ANALYSIS_EDGE.
const GRAIN_CORR_AT_1 = -0.166;
const GRAIN_CORR_PER_SIZE = 0.27;
/** Measured grain std per unit of the Grain setting, by grain size. */
const GRAIN_TABLE: [number, number][] = [[0.7, 0.045], [1, 0.054], [1.5, 0.034], [2, 0.026], [3, 0.018]];
function grainPerUnit(size: number) {
  const t = GRAIN_TABLE;
  if (size <= t[0][0]) return t[0][1];
  for (let i = 1; i < t.length; i++) if (size <= t[i][0]) return t[i - 1][1] + (t[i][1] - t[i - 1][1]) * ((size - t[i - 1][0]) / (t[i][0] - t[i - 1][0]));
  return t[t.length - 1][1];
}
/** Detail ratio left by softness s (renderer calibration), inverted. */
const SOFT_TABLE: [number, number][] = [[0, 1], [0.25, 0.744], [0.5, 0.458], [0.75, 0.2], [1, 0.17]];
const VIG_TABLE: [number, number][] = [[0, 1], [0.25, 0.876], [0.5, 0.722], [0.75, 0.534], [1, 0.298]];
function invertTable(table: [number, number][], ratio: number) {
  for (let i = 1; i < table.length; i++) {
    const [s0, r0] = table[i - 1], [s1, r1] = table[i];
    if (ratio >= r1) return s0 + (s1 - s0) * ((r0 - ratio) / (r0 - r1));
  }
  return table[table.length - 1][0];
}
const softnessFor = (ratio: number) => invertTable(SOFT_TABLE, ratio);
const vignetteFor = (ratio: number) => invertTable(VIG_TABLE, ratio);

/** Expose calibration tables for tests and tuning. */
export const CALIBRATION = { SOFT_TABLE, VIG_TABLE, GRAIN_TABLE, GRAIN_CORR_AT_1, GRAIN_CORR_PER_SIZE };

// ---------------------------------------------------------------- words

function describe(src: LookProfile, ref: LookProfile, tone: (L: number) => number,
  anchors: { hue: number; shift: number; ratio: number }[], zd: number[][], tex: Analysis["texture"]): string[] {
  const out: string[] = [];
  const blue = anchors[FAMILIES.findIndex(f => f.id === "blue")];
  if (blue.shift < -12) out.push(blue.ratio < 0.8 ? "Skies and blues turn soft teal" : "Blues lean teal");
  else if (blue.shift > 12) out.push("Blues lean violet");
  const green = anchors[FAMILIES.findIndex(f => f.id === "green")];
  if (Math.abs(green.shift) > 10) out.push(green.shift < 0 ? "Greens lean yellow" : "Greens lean cyan");
  const cr = ref.chroma / Math.max(1, src.chroma);
  if (cr < 0.85) out.push("Muted colour"); else if (cr > 1.15) out.push("Richer colour");
  const d25 = tone(src.lq[25]) - src.lq[25];
  if (d25 < -6) out.push("Deep shadows"); else if (d25 > 6) out.push("Lifted shadows");
  if (ref.lq[99] < 92) out.push("Soft, print-like whites");
  if (ref.lq[1] > 4) out.push("Faded blacks");
  if (zd[2][1] > 3) out.push("Warm highlights"); else if (zd[2][1] < -3) out.push("Cool highlights");
  if (zd[1][0] < -3 || zd[1][1] < -3) out.push("Teal midtones");
  if (zd[0][1] < -3) out.push("Cool shadows"); else if (zd[0][1] > 3) out.push("Warm shadows");
  if (tex.vignette > 0.15) out.push(tex.vignette > 0.45 ? "Strong vignette" : "Vignette");
  if (tex.softness > 0.15) out.push(tex.softness > 0.5 ? "Soft, filmic detail" : "Gently softened detail");
  if (tex.grain > 0.05) out.push(tex.grain > 0.3 ? "Visible grain" : "Fine grain");
  return out.length ? out : ["Close to the source: little to change"];
}
