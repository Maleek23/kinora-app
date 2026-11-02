/**
 * Learn a look from before/after pairs.
 *
 * Each pair is the same shot twice: as it came out of the camera ("before")
 * and as the look renders it ("after"). Every pixel of every pair votes for
 * where its input colour should go, spread over the eight surrounding cells of
 * a 3D grid. Cells with plenty of votes take their average; cells with few lean
 * toward leaving colour alone; cells with none are filled smoothly from their
 * neighbours. The result is one LUT that fits all the pairs at once.
 */

import { deltaE2000 } from "../../../../packages/color-core/src/ciede2000";
import { sampleCustom, srgbToLab, type CustomLut, type Vec3 } from "./pipeline";

export interface PairImages { name: string; before: Uint8ClampedArray; after: Uint8ClampedArray; width: number; height: number }
export interface PairReport { name: string; deltaE: number; startDeltaE: number; similarity: number; suspect: boolean }
export interface PairFit { lut: CustomLut; pairs: PairReport[]; deltaE: number; coverage: number }

/** Decode an image file to RGBA at a given size (or fit its long edge to `edge`). */
export async function decodeTo(file: Blob, size: { width: number; height: number } | { edge: number }) {
  const bmp = await createImageBitmap(file);
  let w: number, h: number;
  if ("edge" in size) { const k = size.edge / Math.max(bmp.width, bmp.height); w = Math.max(1, Math.round(bmp.width * k)); h = Math.max(1, Math.round(bmp.height * k)); }
  else ({ width: w, height: h } = size);
  const c = document.createElement("canvas"); c.width = w; c.height = h;
  const ctx = c.getContext("2d", { willReadFrequently: true })!;
  ctx.drawImage(bmp, 0, 0, w, h); bmp.close();
  return { data: ctx.getImageData(0, 0, w, h).data, width: w, height: h };
}

/** Luminance correlation between two images of the same size: ~1 for the same shot. */
function similarity(a: Uint8ClampedArray, b: Uint8ClampedArray): number {
  let n = 0, sa = 0, sb = 0, saa = 0, sbb = 0, sab = 0;
  for (let i = 0; i < a.length; i += 4) {
    const x = 0.2126 * a[i] + 0.7152 * a[i + 1] + 0.0722 * a[i + 2];
    const y = 0.2126 * b[i] + 0.7152 * b[i + 1] + 0.0722 * b[i + 2];
    n++; sa += x; sb += y; saa += x * x; sbb += y * y; sab += x * y;
  }
  const cov = sab / n - (sa / n) * (sb / n), va = saa / n - (sa / n) ** 2, vb = sbb / n - (sb / n) ** 2;
  return va > 1e-6 && vb > 1e-6 ? cov / Math.sqrt(va * vb) : 0;
}

const de = (x: Vec3, y: Vec3) => {
  const a = srgbToLab(x), b = srgbToLab(y);
  return deltaE2000({ l: a[0], a: a[1], b: a[2] }, { l: b[0], a: b[1], b: b[2] });
};

/**
 * Fit one LUT across all pairs. `input` maps a before pixel to the colour the
 * LUT will actually receive (the Lab applies custom LUTs on top of its neutral
 * development, so pass that transform here).
 */
export function fitPairs(pairs: PairImages[], input: (c: Vec3) => Vec3, title: string, size = 17): PairFit {
  const n = size, m = n - 1, cells = n * n * n;
  const wsum = new Float64Array(cells), tsum = new Float64Array(cells * 3);
  const ins: Float32Array[] = [];
  const memo = new Map<number, Vec3>();
  const mapIn = (r: number, g: number, b: number) => {
    const k = (r << 16) | (g << 8) | b; let v = memo.get(k);
    if (!v) { v = input([r / 255, g / 255, b / 255]); memo.set(k, v); }
    return v;
  };

  for (const p of pairs) {
    const px = p.before.length / 4, inp = new Float32Array(px * 3);
    for (let i = 0; i < px; i++) {
      const c = mapIn(p.before[i * 4], p.before[i * 4 + 1], p.before[i * 4 + 2]);
      inp[i * 3] = c[0]; inp[i * 3 + 1] = c[1]; inp[i * 3 + 2] = c[2];
      const t = [p.after[i * 4] / 255, p.after[i * 4 + 1] / 255, p.after[i * 4 + 2] / 255];
      // Spread the vote over the 8 surrounding grid cells (trilinear weights)
      const f = [c[0] * m, c[1] * m, c[2] * m], i0 = f.map(v => Math.min(m - 1, Math.max(0, Math.floor(v))));
      const fr = f.map((v, k) => Math.min(1, Math.max(0, v - i0[k])));
      for (let dz = 0; dz < 2; dz++) for (let dy = 0; dy < 2; dy++) for (let dx = 0; dx < 2; dx++) {
        const w = (dx ? fr[0] : 1 - fr[0]) * (dy ? fr[1] : 1 - fr[1]) * (dz ? fr[2] : 1 - fr[2]);
        if (w < 1e-4) continue;
        const cell = ((i0[2] + dz) * n + (i0[1] + dy)) * n + (i0[0] + dx);
        wsum[cell] += w;
        for (let ch = 0; ch < 3; ch++) tsum[cell * 3 + ch] += w * t[ch];
      }
    }
    ins.push(inp);
  }

  // Offsets from identity: observed cells hold their average, leaning toward
  // identity when evidence is thin (lambda), unobserved ones are filled by
  // relaxing toward the mean of their neighbours (a smooth, harmonic fill).
  const lambda = 0.75 * pairs.length;
  const id = (cell: number, ch: number) => { const r = cell % n, g = Math.floor(cell / n) % n, b = Math.floor(cell / (n * n)); return [r, g, b][ch] / m; };
  const obs = new Float64Array(cells * 3), conf = new Float64Array(cells);
  let covered = 0;
  for (let c = 0; c < cells; c++) {
    conf[c] = wsum[c] / (wsum[c] + lambda);
    if (wsum[c] > 1) covered++;
    for (let ch = 0; ch < 3; ch++) obs[c * 3 + ch] = wsum[c] > 0 ? tsum[c * 3 + ch] / wsum[c] - id(c, ch) : 0;
  }
  let d = Float64Array.from(obs);
  for (let it = 0; it < 300; it++) {
    const nd = new Float64Array(cells * 3);
    for (let b = 0; b < n; b++) for (let g = 0; g < n; g++) for (let r = 0; r < n; r++) {
      const c = (b * n + g) * n + r;
      let k = 0; const acc = [0, 0, 0];
      const add = (rr: number, gg: number, bb: number) => {
        if (rr < 0 || gg < 0 || bb < 0 || rr > m || gg > m || bb > m) return;
        const q = ((bb * n + gg) * n + rr) * 3; acc[0] += d[q]; acc[1] += d[q + 1]; acc[2] += d[q + 2]; k++;
      };
      add(r - 1, g, b); add(r + 1, g, b); add(r, g - 1, b); add(r, g + 1, b); add(r, g, b - 1); add(r, g, b + 1);
      // Far from any data the fill fades gently back toward identity
      const decay = 0.995;
      for (let ch = 0; ch < 3; ch++) nd[c * 3 + ch] = conf[c] * obs[c * 3 + ch] + (1 - conf[c]) * decay * acc[ch] / k;
    }
    d = nd;
  }
  const data = new Float32Array(cells * 3);
  for (let c = 0; c < cells; c++) for (let ch = 0; ch < 3; ch++) data[c * 3 + ch] = Math.min(1, Math.max(0, id(c, ch) + d[c * 3 + ch]));
  const lut: CustomLut = { size: n, data, title };

  // How well the one LUT reproduces each pair
  const reports: PairReport[] = pairs.map((p, pi) => {
    const px = p.before.length / 4, step = Math.max(1, Math.floor(px / 6000));
    let sum = 0, sum0 = 0, k = 0;
    for (let i = 0; i < px; i += step) {
      const c: Vec3 = [ins[pi][i * 3], ins[pi][i * 3 + 1], ins[pi][i * 3 + 2]];
      const t: Vec3 = [p.after[i * 4] / 255, p.after[i * 4 + 1] / 255, p.after[i * 4 + 2] / 255];
      sum += de(sampleCustom(lut, c), t); sum0 += de(c, t); k++;
    }
    const sim = similarity(p.before, p.after), deltaE = sum / k;
    return { name: p.name, deltaE, startDeltaE: sum0 / k, similarity: sim, suspect: sim < 0.6 || deltaE > 12 };
  });
  const total = reports.reduce((a, r) => a + r.deltaE, 0) / Math.max(1, reports.length);
  return { lut, pairs: reports, deltaE: total, coverage: covered / cells };
}
