/**
 * A small RGB + luma histogram of what Develop shows (the rendered preview),
 * read back from the preview canvas at a few thousand pixels. Cheap enough to
 * run after every settled redraw.
 */
export type Histogram = { r: Float32Array; g: Float32Array; b: Float32Array; l: Float32Array; clipLo: number; clipHi: number };

export const HIST_BINS = 64;

let scratch: HTMLCanvasElement | null = null;

/** Reads a canvas (WebGL is fine, right after it was drawn) into a normalised histogram. */
export function readHistogram(src: CanvasImageSource, w: number, h: number): Histogram | null {
  if (!w || !h) return null;
  const s = Math.min(1, 160 / Math.max(w, h));
  const cw = Math.max(1, Math.round(w * s)), ch = Math.max(1, Math.round(h * s));
  scratch ??= document.createElement("canvas");
  scratch.width = cw; scratch.height = ch;
  const ctx = scratch.getContext("2d", { willReadFrequently: true });
  if (!ctx) return null;
  try { ctx.drawImage(src, 0, 0, cw, ch); } catch { return null; }
  const d = ctx.getImageData(0, 0, cw, ch).data;
  return histogramOf(d);
}

/** Histogram of RGBA bytes: each channel scaled so its tallest bin is 1 (bin 0 and the last bin excluded from the scale). */
export function histogramOf(d: Uint8ClampedArray): Histogram {
  const r = new Float32Array(HIST_BINS), g = new Float32Array(HIST_BINS), b = new Float32Array(HIST_BINS), l = new Float32Array(HIST_BINS);
  const k = HIST_BINS / 256;
  let lo = 0, hi = 0, n = 0;
  for (let i = 0; i < d.length; i += 4) {
    const R = d[i], G = d[i + 1], B = d[i + 2];
    r[(R * k) | 0]++; g[(G * k) | 0]++; b[(B * k) | 0]++;
    const Y = 0.2126 * R + 0.7152 * G + 0.0722 * B;
    l[(Y * k) | 0]++;
    if (R <= 1 && G <= 1 && B <= 1) lo++;
    if (R >= 254 || G >= 254 || B >= 254) hi++;
    n++;
  }
  for (const a of [r, g, b, l]) {
    let m = 1;
    for (let i = 1; i < HIST_BINS - 1; i++) m = Math.max(m, a[i]);
    for (let i = 0; i < HIST_BINS; i++) a[i] = Math.min(1, a[i] / m);
  }
  return { r, g, b, l, clipLo: n ? lo / n : 0, clipHi: n ? hi / n : 0 };
}

/** An SVG path (0..W × 0..H, baseline at the bottom) for one channel. */
export function histPath(a: Float32Array, W: number, H: number): string {
  let p = `M0 ${H}`;
  for (let i = 0; i < a.length; i++) {
    const x = (i / (a.length - 1)) * W, y = H - a[i] * H;
    p += ` L${x.toFixed(1)} ${y.toFixed(1)}`;
  }
  return p + ` L${W} ${H} Z`;
}
