/**
 * Merge: several frames of a short burst averaged into one cleaner still, the way
 * phone night modes do it, in three steps:
 *
 *  1. Line each frame up with the first (the shot you pressed for): a coarse-to-fine
 *     search for the shift that best matches it, on small copies first, then at
 *     full size, so a hand that drifts a few pixels doesn't smear every edge.
 *  2. Leave out what moved: a frame that won't line up is skipped, and inside a
 *     frame every pixel that still differs from the first frame (a person walking,
 *     a leaf, an edge the shift can't fix) keeps the first frame's value.
 *  3. Average what's left. Random sensor noise cancels; detail stays.
 *
 * Shifts only (no rotation): enough for the short burst a still takes. Pure
 * functions on pixel arrays, so it's tested without a browser.
 */

/** A luma image (0..255). */
export interface Plane { d: Float32Array; w: number; h: number }

/** Luma of an RGBA image. */
export function lumaPlane(rgba: Uint8ClampedArray, w: number, h: number): Plane {
  const d = new Float32Array(w * h);
  for (let i = 0, j = 0; j < d.length; i += 4, j++) d[j] = 0.25 * rgba[i] + 0.5 * rgba[i + 1] + 0.25 * rgba[i + 2];
  return { d, w, h };
}

type Get = (x: number, y: number) => number;
const planeGet = (p: Plane): Get => (x, y) => p.d[y * p.w + x];
/** Luma straight from a full-size RGBA frame (no 33 MB copy at 4K). */
export const rgbaGet = (rgba: Uint8ClampedArray, w: number): Get => (x, y) => {
  const i = (y * w + x) * 4;
  return 0.25 * rgba[i] + 0.5 * rgba[i + 1] + 0.25 * rgba[i + 2];
};

/**
 * The shift (dx, dy) within `radius` of `guess` where cur(x + dx, y + dy) best
 * matches ref(x, y), by mean absolute difference over a grid of points in the
 * middle of the frame. `err` is that mean difference (0..255).
 */
export function findShift(ref: Get, cur: Get, w: number, h: number, guess: [number, number], radius: number, maxPoints = 12000) {
  const reach = radius + Math.max(Math.abs(guess[0]), Math.abs(guess[1]));
  const x0 = Math.max(reach, Math.floor(w * 0.1)), x1 = Math.min(w - reach, Math.ceil(w * 0.9));
  const y0 = Math.max(reach, Math.floor(h * 0.1)), y1 = Math.min(h - reach, Math.ceil(h * 0.9));
  if (x1 <= x0 || y1 <= y0) return { dx: guess[0], dy: guess[1], err: Infinity };
  const step = Math.max(1, Math.round(Math.sqrt(((x1 - x0) * (y1 - y0)) / maxPoints)));
  const xs: number[] = [], ys: number[] = [], rv: number[] = [];
  for (let y = y0; y < y1; y += step) for (let x = x0; x < x1; x += step) { xs.push(x); ys.push(y); rv.push(ref(x, y)); }
  let best = { dx: guess[0], dy: guess[1], err: Infinity };
  for (let dy = guess[1] - radius; dy <= guess[1] + radius; dy++) {
    for (let dx = guess[0] - radius; dx <= guess[0] + radius; dx++) {
      let s = 0;
      for (let k = 0; k < xs.length; k++) {
        s += Math.abs(rv[k] - cur(xs[k] + dx, ys[k] + dy));
        if (s >= best.err * xs.length) break; // already worse than the best
      }
      const err = s / xs.length;
      if (err < best.err) best = { dx, dy, err };
    }
  }
  return best;
}

/** One level of the search: a small copy of the frame and how much smaller it is. */
export interface Level { plane: Plane; factor: number }

/**
 * Coarse-to-fine shift of `cur` against `ref`: small copies first (largest
 * factor first), then full size. Returns the full-size shift and its error.
 */
export function alignFrames(refLv: Level[], curLv: Level[], ref: Uint8ClampedArray, cur: Uint8ClampedArray, w: number, h: number, coarseRadius = 8) {
  let gx = 0, gy = 0, prevF = 0;
  for (let i = 0; i < refLv.length; i++) {
    const { plane, factor } = refLv[i];
    const r = prevF ? Math.ceil(prevF / factor) + 1 : coarseRadius;
    const s = findShift(planeGet(plane), planeGet(curLv[i].plane), plane.w, plane.h, [Math.round(gx / factor), Math.round(gy / factor)], r);
    gx = s.dx * factor; gy = s.dy * factor; prevF = factor;
  }
  // Full size: within one small-copy pixel of the last estimate (or a plain search for small frames)
  return findShift(rgbaGet(ref, w), rgbaGet(cur, w), w, h, [gx, gy], prevF ? prevF + 1 : coarseRadius);
}

/** A frame whose best match still differs this much on average is left out (blur or a big move). */
export const FRAME_REJECT = 14;
/** A pixel that differs from the first frame by more than this (luma, 0..255) keeps the first frame's value. */
export const PIXEL_TOLERANCE = 20;

/** Running sum of the merge: starts as the first frame. */
export function startMerge(ref: Uint8ClampedArray, w: number, h: number) {
  const sum = new Uint16Array(w * h * 3), count = new Uint8Array(w * h).fill(1);
  for (let i = 0, j = 0, k = 0; k < count.length; i += 4, j += 3, k++) { sum[j] = ref[i]; sum[j + 1] = ref[i + 1]; sum[j + 2] = ref[i + 2]; }
  return { sum, count };
}

/** Add one frame, shifted by (dx, dy), leaving out pixels that don't match the first frame. */
export function addFrame(m: { sum: Uint16Array; count: Uint8Array }, ref: Uint8ClampedArray, cur: Uint8ClampedArray, w: number, h: number, dx: number, dy: number, tol = PIXEL_TOLERANCE) {
  const { sum, count } = m, t4 = tol * 4;
  const ya = Math.max(0, -dy), yb = Math.min(h, h - dy), xa = Math.max(0, -dx), xb = Math.min(w, w - dx);
  for (let y = ya; y < yb; y++) {
    let k = y * w + xa, i = k * 4, j = ((y + dy) * w + xa + dx) * 4;
    for (let x = xa; x < xb; x++, k++, i += 4, j += 4) {
      const r = cur[j], g = cur[j + 1], b = cur[j + 2];
      // luma difference ×4, without the multiply
      const d = Math.abs(ref[i] - r) + 2 * Math.abs(ref[i + 1] - g) + Math.abs(ref[i + 2] - b);
      if (d > t4) continue;
      const s = k * 3;
      sum[s] += r; sum[s + 1] += g; sum[s + 2] += b; count[k]++;
    }
  }
}

/** The merged frame, into `out` (RGBA). */
export function finishMerge(m: { sum: Uint16Array; count: Uint8Array }, out: Uint8ClampedArray) {
  const { sum, count } = m;
  for (let k = 0, i = 0, s = 0; k < count.length; k++, i += 4, s += 3) {
    const n = count[k];
    out[i] = sum[s] / n + 0.5; out[i + 1] = sum[s + 1] / n + 0.5; out[i + 2] = sum[s + 2] / n + 0.5; out[i + 3] = 255;
  }
}

/** How much smaller each search level is for a frame this wide (largest first), e.g. 3840 → [24, 6]. */
export function levelFactors(w: number): number[] {
  const out: number[] = [];
  for (const target of [160, 640]) {
    const f = Math.max(1, Math.round(w / target));
    if (f > 1 && !out.includes(f)) out.push(f);
  }
  return out;
}
