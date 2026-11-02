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

export interface PairImages {
  name: string; before: Uint8ClampedArray; after: Uint8ClampedArray; width: number; height: number;
  /** Pixels to learn from (1) or ignore (0): outside the overlap, or where the scene changed. */
  mask?: Uint8Array;
}
export interface PairReport {
  name: string; deltaE: number; startDeltaE: number; similarity: number; suspect: boolean;
  /** Share of the frame that was used (after alignment and dropping changed areas). */
  usable?: number;
}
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
function similarity(a: Uint8ClampedArray, b: Uint8ClampedArray, mask?: Uint8Array): number {
  let n = 0, sa = 0, sb = 0, saa = 0, sbb = 0, sab = 0;
  for (let i = 0; i < a.length; i += 4) {
    if (mask && !mask[i / 4]) continue;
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

  // Each cell also keeps a sample of the colour shifts voted by the pixels nearest
  // to it; its value is their median, so when part of the frame disagrees (a
  // reflection that changed between shots) the majority wins instead of the average
  const CAP = 40, samples = new Map<number, number[]>(), seen = new Map<number, number>();
  let rng = 12345;
  const vote = (cell: number, o: number[]) => {
    const k = (seen.get(cell) ?? 0) + 1; seen.set(cell, k);
    let arr = samples.get(cell); if (!arr) { arr = []; samples.set(cell, arr); }
    if (arr.length < CAP * 3) { arr.push(o[0], o[1], o[2]); return; }
    rng = (rng * 1103515245 + 12345) & 0x7fffffff; // reservoir sampling
    const j = rng % k; if (j < CAP) { arr[j * 3] = o[0]; arr[j * 3 + 1] = o[1]; arr[j * 3 + 2] = o[2]; }
  };

  for (const p of pairs) {
    const px = p.before.length / 4, inp = new Float32Array(px * 3);
    for (let i = 0; i < px; i++) {
      if (p.mask && !p.mask[i]) continue;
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
        // Vote with the colour shift (target minus input) carried to the cell's
        // own position, so a cell isn't biased by where its neighbours sit
        const pos = [(i0[0] + dx) / m, (i0[1] + dy) / m, (i0[2] + dz) / m];
        for (let ch = 0; ch < 3; ch++) tsum[cell * 3 + ch] += w * (t[ch] - c[ch] + pos[ch]);
      }
      const near = Math.round(f[2]) * n * n + Math.round(f[1]) * n + Math.round(f[0]);
      vote(Math.min(cells - 1, near), [t[0] - c[0], t[1] - c[1], t[2] - c[2]]);
    }
    ins.push(inp);
  }
  for (const [cell, arr] of samples) {
    if (arr.length < 9) continue; // too few to trust a median: keep the average
    const pos = [(cell % n) / m, (Math.floor(cell / n) % n) / m, Math.floor(cell / (n * n)) / m];
    for (let ch = 0; ch < 3; ch++) {
      const v: number[] = []; for (let j = ch; j < arr.length; j += 3) v.push(arr[j]);
      v.sort((a, b) => a - b);
      tsum[cell * 3 + ch] = wsum[cell] * (pos[ch] + v[v.length >> 1]);
    }
  }

  // Global prior: one smooth colour model (an affine RGB transform, ridge-
  // regularised toward identity) fitted to every pair. It is what unseen colours
  // fall back to, so a look learned from night shots still behaves sensibly on a
  // daylight sky. The grid then only stores local corrections on top of it.
  const prior = fitPrior(wsum, tsum, n);
  const base = new Float64Array(cells * 3);
  for (let c = 0; c < cells; c++) {
    const v = prior([(c % n) / m, (Math.floor(c / n) % n) / m, Math.floor(c / (n * n)) / m]);
    base[c * 3] = v[0]; base[c * 3 + 1] = v[1]; base[c * 3 + 2] = v[2];
  }
  // Residuals from the prior: observed cells hold their average, leaning toward
  // the prior when evidence is thin (lambda); unobserved ones are filled by
  // relaxing toward the mean of their neighbours, fading back to the prior.
  const lambda = 0.75 * pairs.length;
  const obs = new Float64Array(cells * 3), conf = new Float64Array(cells);
  let covered = 0;
  for (let c = 0; c < cells; c++) {
    conf[c] = wsum[c] / (wsum[c] + lambda);
    if (wsum[c] > 1) covered++;
    for (let ch = 0; ch < 3; ch++) obs[c * 3 + ch] = wsum[c] > 0 ? tsum[c * 3 + ch] / wsum[c] - base[c * 3 + ch] : 0;
  }
  let d = Float64Array.from(obs);
  for (let it = 0; it < 200; it++) {
    const nd = new Float64Array(cells * 3);
    for (let b = 0; b < n; b++) for (let g = 0; g < n; g++) for (let r = 0; r < n; r++) {
      const c = (b * n + g) * n + r;
      let k = 0; const acc = [0, 0, 0];
      const add = (rr: number, gg: number, bb: number) => {
        if (rr < 0 || gg < 0 || bb < 0 || rr > m || gg > m || bb > m) return;
        const q = ((bb * n + gg) * n + rr) * 3; acc[0] += d[q]; acc[1] += d[q + 1]; acc[2] += d[q + 2]; k++;
      };
      add(r - 1, g, b); add(r + 1, g, b); add(r, g - 1, b); add(r, g + 1, b); add(r, g, b - 1); add(r, g, b + 1);
      const decay = 0.9; // local corrections fade quickly back to the global model
      for (let ch = 0; ch < 3; ch++) nd[c * 3 + ch] = conf[c] * obs[c * 3 + ch] + (1 - conf[c]) * decay * acc[ch] / k;
    }
    d = nd;
  }
  const data = new Float32Array(cells * 3);
  // Local corrections are bounded: the global model carries the look, the grid
  // refines it, and no single patch of the frame can drag a colour far away
  const LOCAL = 0.12;
  for (let c = 0; c < cells; c++) for (let ch = 0; ch < 3; ch++) data[c * 3 + ch] = Math.min(1, Math.max(0, base[c * 3 + ch] + Math.max(-LOCAL, Math.min(LOCAL, d[c * 3 + ch]))));
  const lut: CustomLut = { size: n, data, title };

  // How well the one LUT reproduces each pair
  const reports: PairReport[] = pairs.map((p, pi) => {
    const px = p.before.length / 4, step = Math.max(1, Math.floor(px / 6000));
    let sum = 0, sum0 = 0, k = 0;
    for (let i = 0; i < px; i += step) {
      if (p.mask && !p.mask[i]) continue;
      const c: Vec3 = [ins[pi][i * 3], ins[pi][i * 3 + 1], ins[pi][i * 3 + 2]];
      const t: Vec3 = [p.after[i * 4] / 255, p.after[i * 4 + 1] / 255, p.after[i * 4 + 2] / 255];
      sum += de(sampleCustom(lut, c), t); sum0 += de(c, t); k++;
    }
    const sim = similarity(p.before, p.after, p.mask), deltaE = sum / Math.max(1, k);
    const usable = p.mask ? p.mask.reduce((a, v) => a + v, 0) / px : 1;
    return { name: p.name, deltaE, startDeltaE: sum0 / Math.max(1, k), similarity: sim, suspect: sim < 0.6 || deltaE > 12 || usable < 0.15, usable };
  });
  const total = reports.reduce((a, r) => a + r.deltaE, 0) / Math.max(1, reports.length);
  return { lut, pairs: reports, deltaE: total, coverage: covered / cells };
}

/**
 * Terms of the global model: an affine colour transform. Higher orders fit the
 * training pairs a little better but extrapolate badly to colours the pairs
 * never showed (tested on held-out photos), and the local grid already
 * captures the curvature wherever there is data.
 */
function terms(r: number, g: number, b: number): number[] {
  return [1, r, g, b];
}

/**
 * Fit the global colour model from the accumulated grid votes (each observed
 * cell is one weighted sample, so large flat areas don't dominate). Ridge
 * regularisation pulls the model toward identity where data is thin.
 */
function fitPrior(wsum: Float64Array, tsum: Float64Array, n: number): (c: Vec3) => Vec3 {
  const m = n - 1, T = terms(0, 0, 0).length, A = new Float64Array(T * T), B = new Float64Array(T * 3);
  let samples = 0;
  for (let c = 0; c < wsum.length; c++) {
    if (wsum[c] <= 0.5) continue;
    const r = (c % n) / m, g = (Math.floor(c / n) % n) / m, b = Math.floor(c / (n * n)) / m;
    const x = terms(r, g, b), w = Math.sqrt(wsum[c]);
    for (let i = 0; i < T; i++) {
      for (let j = 0; j < T; j++) A[i * T + j] += w * x[i] * x[j];
      for (let ch = 0; ch < 3; ch++) B[i * 3 + ch] += w * x[i] * (tsum[c * 3 + ch] / wsum[c]);
    }
    samples++;
  }
  if (samples < 8) return c => c;
  // Ridge toward identity: solve (A + λI) β = B + λ β_identity
  const lam = 1e-3 * (A.reduce((s, v, i) => (i % (T + 1) === 0 ? s + v : s), 0) / T) + 1e-6;
  for (let i = 0; i < T; i++) A[i * T + i] += lam;
  B[1 * 3 + 0] += lam; B[2 * 3 + 1] += lam; B[3 * 3 + 2] += lam;
  const beta = solve(A, B, T, 3);
  return ([r, g, b]) => {
    const x = terms(r, g, b), o: Vec3 = [0, 0, 0];
    for (let i = 0; i < T; i++) for (let ch = 0; ch < 3; ch++) o[ch] += x[i] * beta[i * 3 + ch];
    return [Math.min(1, Math.max(0, o[0])), Math.min(1, Math.max(0, o[1])), Math.min(1, Math.max(0, o[2]))];
  };
}

/** Gaussian elimination with partial pivoting for A X = B (A is T×T, B is T×k). */
function solve(A0: Float64Array, B0: Float64Array, T: number, k: number): Float64Array {
  const A = Float64Array.from(A0), B = Float64Array.from(B0);
  for (let col = 0; col < T; col++) {
    let piv = col;
    for (let r = col + 1; r < T; r++) if (Math.abs(A[r * T + col]) > Math.abs(A[piv * T + col])) piv = r;
    if (piv !== col) {
      for (let j = 0; j < T; j++) [A[col * T + j], A[piv * T + j]] = [A[piv * T + j], A[col * T + j]];
      for (let j = 0; j < k; j++) [B[col * k + j], B[piv * k + j]] = [B[piv * k + j], B[col * k + j]];
    }
    const p = A[col * T + col] || 1e-12;
    for (let r = 0; r < T; r++) {
      if (r === col) continue;
      const f = A[r * T + col] / p;
      if (!f) continue;
      for (let j = col; j < T; j++) A[r * T + j] -= f * A[col * T + j];
      for (let j = 0; j < k; j++) B[r * k + j] -= f * B[col * k + j];
    }
  }
  const X = new Float64Array(T * k);
  for (let i = 0; i < T; i++) for (let j = 0; j < k; j++) X[i * k + j] = B[i * k + j] / A[i * T + i];
  return X;
}

// ---------------------------------------------------------------- unaligned pairs

export interface Pixels { data: Uint8ClampedArray; width: number; height: number }

/** Edge strength of an image at a small size: alignment works on structure, which survives a colour grade. */
function edgeMap(img: Pixels, edge: number) {
  const k = edge / Math.max(img.width, img.height);
  const w = Math.max(8, Math.round(img.width * k)), h = Math.max(8, Math.round(img.height * k));
  const Y = new Float32Array(w * h);
  // Box-average downsample of luminance
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const x0 = Math.floor((x / w) * img.width), x1 = Math.max(x0 + 1, Math.floor(((x + 1) / w) * img.width));
    const y0 = Math.floor((y / h) * img.height), y1 = Math.max(y0 + 1, Math.floor(((y + 1) / h) * img.height));
    let s = 0, n = 0;
    for (let yy = y0; yy < y1; yy += 2) for (let xx = x0; xx < x1; xx += 2) {
      const i = (yy * img.width + xx) * 4; s += 0.2126 * img.data[i] + 0.7152 * img.data[i + 1] + 0.0722 * img.data[i + 2]; n++;
    }
    Y[y * w + x] = s / Math.max(1, n);
  }
  const G = new Float32Array(w * h);
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x;
    G[i] = Math.hypot(Y[i + 1] - Y[i - 1], Y[i + w] - Y[i - w]);
  }
  return { G, w, h };
}

/** Normalised cross-correlation of before-edges with after-edges under x' = x·s + dx, y' = y·s + dy. */
function ncc(a: { G: Float32Array; w: number; h: number }, b: { G: Float32Array; w: number; h: number }, s: number, dx: number, dy: number) {
  let n = 0, sa = 0, sb = 0, saa = 0, sbb = 0, sab = 0;
  for (let y = 1; y < a.h - 1; y++) {
    const by = Math.round(y * s + dy); if (by < 1 || by >= b.h - 1) continue;
    for (let x = 1; x < a.w - 1; x++) {
      const bx = Math.round(x * s + dx); if (bx < 1 || bx >= b.w - 1) continue;
      const u = a.G[y * a.w + x], v = b.G[by * b.w + bx];
      n++; sa += u; sb += v; saa += u * u; sbb += v * v; sab += u * v;
    }
  }
  const overlap = n / ((a.w - 2) * (a.h - 2));
  if (overlap < 0.45) return { score: -1, overlap };
  const cov = sab / n - (sa / n) * (sb / n), va = saa / n - (sa / n) ** 2, vb = sbb / n - (sb / n) ** 2;
  return { score: va > 1e-9 && vb > 1e-9 ? cov / Math.sqrt(va * vb) : 0, overlap };
}

/**
 * Line up an "after" shot with its "before" when they weren't taken from exactly
 * the same spot or framing: search scale and shift on edge maps (coarse, then
 * fine) and resample the after into the before's frame. Pixels outside the
 * overlap are masked out.
 */
export function alignPair(before: Pixels, after: Pixels): { after: Uint8ClampedArray; mask: Uint8Array; score: number; scale: number } {
  // Coarse search at a small size
  let best = { score: -2, s: 1, dx: 0, dy: 0 };
  // Size the after's edge map so its height matches the before's (same vertical field of view to start)
  const A0 = edgeMap(before, 72), B0 = edgeMap(after, (A0.h * Math.max(after.width, after.height)) / after.height);
  const base0 = B0.h / A0.h; // same vertical field of view to start with
  for (let si = -8; si <= 8; si++) {
    const s = base0 * Math.pow(1.04, si);
    const rx = Math.max(2, Math.round(B0.w - A0.w * s)), ry = Math.max(2, Math.round(B0.h - A0.h * s));
    for (let dy = Math.min(0, ry) - 6; dy <= Math.max(0, ry) + 6; dy++) for (let dx = Math.min(0, rx) - 6; dx <= Math.max(0, rx) + 6; dx++) {
      const r = ncc(A0, B0, s, dx, dy);
      if (r.score > best.score) best = { score: r.score, s, dx, dy };
    }
  }
  // Refine at a larger size around the coarse answer
  const F = 3, A1 = edgeMap(before, 72 * F), B1 = edgeMap(after, (Math.max(B0.w, B0.h) * F));
  const kx = B1.w / B0.w, ka = A1.w / A0.w; // size factors between levels
  let fine = { score: -2, s: best.s * kx / ka, dx: best.dx * kx, dy: best.dy * kx };
  const c = { ...fine };
  for (let si = -3; si <= 3; si++) {
    const s = c.s * Math.pow(1.01, si);
    for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
      const r = ncc(A1, B1, s, c.dx + dx, c.dy + dy);
      if (r.score > fine.score) fine = { score: r.score, s, dx: c.dx + dx, dy: c.dy + dy };
    }
  }
  // Resample the full after image into the before's pixel grid (bilinear)
  const sx = (after.width / B1.w), sy = (after.height / B1.h), bx = before.width / A1.w, by = before.height / A1.h;
  const out = new Uint8ClampedArray(before.width * before.height * 4), mask = new Uint8Array(before.width * before.height);
  for (let y = 0; y < before.height; y++) for (let x = 0; x < before.width; x++) {
    const ax = x / bx, ay = y / by; // in A1 units
    const X = (ax * fine.s + fine.dx) * sx, Y = (ay * fine.s + fine.dy) * sy; // in after pixels
    const i = (y * before.width + x) * 4;
    if (X < 0 || Y < 0 || X > after.width - 1.001 || Y > after.height - 1.001) { out[i + 3] = 255; continue; }
    const x0 = Math.floor(X), y0 = Math.floor(Y), fx = X - x0, fy = Y - y0;
    for (let ch = 0; ch < 3; ch++) {
      const g = (xx: number, yy: number) => after.data[(yy * after.width + xx) * 4 + ch];
      out[i + ch] = (g(x0, y0) * (1 - fx) + g(x0 + 1, y0) * fx) * (1 - fy) + (g(x0, y0 + 1) * (1 - fx) + g(x0 + 1, y0 + 1) * fx) * fy;
    }
    out[i + 3] = 255; mask[y * before.width + x] = 1;
  }
  return { after: out, mask, score: fine.score, scale: fine.s * (sx / bx) };
}

/**
 * Fit, then drop the pixels the fit can't explain (things that moved or changed
 * between the two shots: people, billboards, cars) and fit again.
 */
export function fitPairsRobust(pairs: PairImages[], input: (c: Vec3) => Vec3, title: string, size = 17): PairFit {
  // 1. Learn from areas whose structure is confirmed to match in both shots
  const masks = pairs.map(p => dropChangedAreas(p));
  const confirmedShare = masks.reduce((a, m) => a + m.confirmed.reduce((s, v) => s + v, 0), 0) / pairs.reduce((a, p) => a + p.width * p.height, 0);
  const seed = confirmedShare > 0.08 ? pairs.map((p, i) => ({ ...p, mask: masks[i].confirmed })) : pairs.map((p, i) => ({ ...p, mask: masks[i].candidate }));
  const first = fitPairs(seed, input, title, size);
  // 2. Admit every candidate pixel (flat areas too) that this fit can explain;
  //    whatever it can't is content that changed between the shots
  const refined = pairs.map((p, pi) => {
    const px = p.before.length / 4, err = new Float32Array(px), vals: number[] = [];
    const cand = masks[pi].candidate;
    for (let i = 0; i < px; i++) {
      if (!cand[i]) { err[i] = -1; continue; }
      const c = input([p.before[i * 4] / 255, p.before[i * 4 + 1] / 255, p.before[i * 4 + 2] / 255]);
      const o = sampleCustom(first.lut, c);
      const e = Math.hypot(o[0] * 255 - p.after[i * 4], o[1] * 255 - p.after[i * 4 + 1], o[2] * 255 - p.after[i * 4 + 2]);
      err[i] = e; if (seed[pi].mask![i] && i % 5 === 0) vals.push(e);
    }
    vals.sort((a, b) => a - b);
    const cut = Math.max(16, 2.2 * (vals[Math.floor(vals.length / 2)] ?? 8));
    const mask = new Uint8Array(px);
    for (let i = 0; i < px; i++) mask[i] = err[i] >= 0 && err[i] <= cut ? 1 : 0;
    return { ...p, mask };
  });
  return fitPairs(refined, input, title, size);
}

/**
 * Mask out blocks where the scene itself changed between the two shots (a new
 * billboard, a different person): the local structure no longer lines up.
 * Lightness structure is compared with a correlation, which a colour grade
 * doesn't change; a flat block must also stay flat, and keep a similar
 * lightness ordering relative to its neighbours.
 */
export function dropChangedAreas(p: PairImages): { confirmed: Uint8Array; candidate: Uint8Array } {
  const { width: w, height: h } = p, B = Math.max(8, Math.round(Math.max(w, h) / 28));
  const mask = p.mask ? Uint8Array.from(p.mask) : new Uint8Array(w * h).fill(1);
  const lum = (d: Uint8ClampedArray, i: number) => 0.2126 * d[i * 4] + 0.7152 * d[i * 4 + 1] + 0.0722 * d[i * 4 + 2];
  const blocks: { x: number; y: number; ma: number; mb: number; keep: boolean; flat?: boolean }[] = [];
  for (let by = 0; by < h; by += B) for (let bx = 0; bx < w; bx += B) {
    let n = 0, sa = 0, sb = 0, saa = 0, sbb = 0, sab = 0;
    for (let y = by; y < Math.min(h, by + B); y++) for (let x = bx; x < Math.min(w, bx + B); x++) {
      const i = y * w + x; if (!mask[i]) continue;
      const a = lum(p.before, i), b = lum(p.after, i);
      n++; sa += a; sb += b; saa += a * a; sbb += b * b; sab += a * b;
    }
    if (n < (B * B) / 3) { blocks.push({ x: bx, y: by, ma: 0, mb: 0, keep: false }); continue; }
    let flat = false;
    const ma = sa / n, mb = sb / n, va = saa / n - ma * ma, vb = sbb / n - mb * mb;
    const sda = Math.sqrt(Math.max(0, va)), sdb = Math.sqrt(Math.max(0, vb));
    let keep: boolean;
    if (sda < 6 && sdb < 6) { keep = true; flat = true; }      // flat in both (sky, walls): unconfirmed
    else if (sda < 3 || sdb < 3) keep = false;                  // detail appeared or vanished
    else keep = (sab / n - ma * mb) / (sda * sdb) > 0.45;       // same structure
    blocks.push({ x: bx, y: by, ma, mb, keep, flat });
  }
  // Lightness ordering: a grade keeps brighter things brighter. Compare each kept
  // block's rank among all blocks in both shots; a big rank jump means new content.
  const kept = blocks.filter(b => b.keep);
  const rank = (key: "ma" | "mb") => { const sorted = kept.map(b => b[key]).sort((a, b) => a - b); return (v: number) => { let lo = 0, hi = sorted.length; while (lo < hi) { const m = (lo + hi) >> 1; if (sorted[m] < v) lo = m + 1; else hi = m; } return lo / Math.max(1, sorted.length); }; };
  const ra = rank("ma"), rb = rank("mb");
  for (const b of kept) if (Math.abs(ra(b.ma) - rb(b.mb)) > 0.3) b.keep = false;
  const confirmed = Uint8Array.from(mask), candidate = Uint8Array.from(mask);
  for (const b of blocks) for (let y = b.y; y < Math.min(h, b.y + B); y++) for (let x = b.x; x < Math.min(w, b.x + B); x++) {
    const i = y * w + x;
    if (!b.keep) { confirmed[i] = 0; candidate[i] = 0; } else if (b.flat) confirmed[i] = 0;
  }
  return { confirmed, candidate };
}
