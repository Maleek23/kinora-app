/**
 * References → a look. Shared by Look Lab (server and in-browser) and the
 * Develop page's "Analyze a look", so one set of references gives the same
 * result everywhere.
 *
 * Plain TypeScript on RGBA pixels (no DOM): callers decode images or video
 * frames however their platform does, then:
 *   1. prepareReference(px)  masks letterbox bars / film borders, rejects
 *                            unusable frames (black, blown, end cards)
 *   2. measure()             analyzer stats per usable reference
 *   3. buildReferenceLook()  pools them and builds the LUT relative to a
 *                            baseline of untouched footage
 */
import { measure, combine, buildLook, DEFAULT_STRENGTHS, type LookProfile, type LookStrengths, type Analysis, type Pixels } from "./analyzer";

export type { Pixels };

/**
 * Untouched camera footage as plain sRGB/Rec.709: the "normal" a reference's
 * look is measured against when the LUT is for other footage (Look Lab exports).
 * Measured from everyday phone shots (day, night, portrait) and neutrally
 * developed iPhone RAW files.
 */
export const UNTOUCHED_SOURCE: LookProfile = {
  lq: [2.6, 9.4, 11.1, 12.5, 13.8, 14.9, 16, 17, 18, 18.8, 19.7, 20.5, 21.3, 22.1, 22.9, 23.6, 24.3, 25, 25.8, 26.5, 27.1, 27.7, 28.2, 28.7, 29.2, 29.6, 30.1, 30.6, 31.1, 31.6, 32.1, 32.6, 33.1, 33.7, 34.2, 34.8, 35.4, 36, 36.6, 37.3, 38.1, 39, 40, 41, 42, 42.9, 43.8, 44.7, 45.5, 46.3, 47, 47.6, 48.3, 49, 49.6, 50.4, 51.1, 51.9, 52.7, 53.4, 54, 54.6, 55.2, 55.8, 56.4, 57, 57.6, 58.2, 58.8, 59.4, 59.9, 60.6, 61.1, 61.7, 62.3, 63, 63.6, 64.2, 64.9, 65.5, 66.2, 67, 67.8, 68.6, 69.5, 70.5, 71.5, 72.5, 73.6, 74.7, 75.8, 77, 78.4, 79.8, 81.2, 82.8, 84.7, 86.9, 89, 90.9, 97.4],
  zones: [[0.5, 0.7, 1], [0.2, 0.6, 1], [0, -0.1, 1]],
  bandChroma: [9, 13.2, 12.5],
  families: { red: { share: 0.046, hue: 15, chroma: 25.8 }, skin: { share: 0.045, hue: 60, chroma: 18.9 }, yellow: { share: 0.093, hue: 90, chroma: 17.7 }, green: { share: 0.069, hue: 126, chroma: 20.1 }, blue: { share: 0.192, hue: 267, chroma: 23.9 }, magenta: { share: 0.016, hue: 326, chroma: 15.5 } },
  chroma: 11.4,
  // Texture of everyday phone output (lens-corrected, sharpened); the RAW files
  // above carry uncorrected lens shading that phone footage never shows.
  texture: { grain: 0.002, grainCorr: 0.2, detail: 17, vignette: 1 },
};

export interface FrameCheck {
  usable: boolean;
  /** Why a frame was left out, in plain words. */
  reason?: string;
  /** Share of the frame that's real picture (not bars or borders). */
  picture: number;
}

const luma = (d: Uint8ClampedArray, i: number) => 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2];

/**
 * Mask what isn't picture by setting alpha to 0, in place: rows and columns that
 * are almost entirely near-black (letterbox and pillarbox bars, the gutters of a
 * film contact sheet). Then decide whether the frame is usable at all.
 */
export function prepareReference(px: Pixels): FrameCheck {
  const { data: d, width: w, height: h } = px;
  const DARK = 16; // 0-255 luma
  const rowDark = new Float32Array(h), colDark = new Float32Array(w);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (luma(d, (y * w + x) * 4) < DARK) { rowDark[y]++; colDark[x]++; }
  }
  const deadRow = Array.from(rowDark, v => v / w > 0.92), deadCol = Array.from(colDark, v => v / h > 0.92);
  let pic = 0, sumL = 0, bright = 0, dark = 0;
  // Histogram of coarse colours for flat-frame (end card, title) detection
  const bins = new Map<number, number>();
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4;
    if (deadRow[y] || deadCol[x]) { d[i + 3] = 0; continue; }
    d[i + 3] = 255;
    const L = luma(d, i);
    pic++; sumL += L; if (L > 250) bright++; if (L < 10) dark++;
    const key = ((d[i] >> 4) << 8) | ((d[i + 1] >> 4) << 4) | (d[i + 2] >> 4);
    bins.set(key, (bins.get(key) ?? 0) + 1);
  }
  const picture = pic / (w * h);
  if (picture < 0.25) return { usable: false, reason: "mostly black bars", picture };
  const meanL = sumL / pic;
  if (meanL < 14 || dark / pic > 0.85) return { usable: false, reason: "too dark (black or fade)", picture };
  if (meanL > 245 || bright / pic > 0.8) return { usable: false, reason: "blown out (flash or white frame)", picture };
  const top = Math.max(...bins.values());
  if (top / pic > 0.6) return { usable: false, reason: "flat frame (title or end card)", picture };
  return { usable: true, picture };
}

/** Coarse similarity of two frames (0..1) from 8×8 luma thumbnails, to skip near-duplicates. */
export function frameSignature(px: Pixels): Float32Array {
  const { data: d, width: w, height: h } = px, sig = new Float32Array(64), n = new Float32Array(64);
  for (let y = 0; y < h; y += 2) for (let x = 0; x < w; x += 2) {
    const i = (y * w + x) * 4; if (d[i + 3] === 0) continue;
    const k = Math.min(7, Math.floor((y / h) * 8)) * 8 + Math.min(7, Math.floor((x / w) * 8));
    sig[k] += luma(d, i); n[k]++;
  }
  for (let k = 0; k < 64; k++) sig[k] = n[k] ? sig[k] / n[k] : 0;
  return sig;
}
export const signatureDistance = (a: Float32Array, b: Float32Array) => {
  let s = 0; for (let k = 0; k < 64; k++) s += Math.abs(a[k] - b[k]); return s / 64 / 255;
};

export interface ReferenceInput { name: string; pixels: Pixels; weight?: number }
export interface ReferenceReport { name: string; used: boolean; reason?: string; picture: number }

/**
 * Measure a set of references (stills and/or video frames already decoded),
 * skipping unusable ones and near-duplicate frames of the same shot.
 */
export function measureReferences(refs: ReferenceInput[]): { profiles: LookProfile[]; weights: number[]; report: ReferenceReport[] } {
  const profiles: LookProfile[] = [], weights: number[] = [], report: ReferenceReport[] = [];
  const sigs: Float32Array[] = [];
  for (const r of refs) {
    const chk = prepareReference(r.pixels);
    if (!chk.usable) { report.push({ name: r.name, used: false, reason: chk.reason, picture: chk.picture }); continue; }
    const sig = frameSignature(r.pixels);
    if (sigs.some(s => signatureDistance(s, sig) < 0.025)) { report.push({ name: r.name, used: false, reason: "same shot as another frame", picture: chk.picture }); continue; }
    sigs.push(sig);
    profiles.push(measure(r.pixels)); weights.push(r.weight ?? 1);
    report.push({ name: r.name, used: true, picture: chk.picture });
  }
  return { profiles, weights, report };
}

/**
 * Build the look. `source` is what the LUT will be applied to: UNTOUCHED_SOURCE
 * for a LUT meant for any footage, or a measured target photo for a match to
 * one shot.
 */
export function buildReferenceLook(profiles: LookProfile[], weights: number[], title: string, source: LookProfile = UNTOUCHED_SOURCE, strengths: LookStrengths = DEFAULT_STRENGTHS, size = 33): Analysis {
  if (!profiles.length) throw new Error("None of the references could be used.");
  return buildLook(source, combine(profiles, weights), title, strengths, size);
}
