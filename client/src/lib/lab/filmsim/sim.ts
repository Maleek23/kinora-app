/**
 * Physically based film emulation: negative -> print -> projection, or
 * negative -> scan, or B&W negative -> B&W print.
 *
 * Film data and pipeline adapted from spectral_film_lut by Jan Lohse (MIT).
 * See ./LICENSE-spectral_film_lut. This is a TypeScript port of the chain in
 * upstream's FilmSpectral (film_spectral.py): input_transform, the colour
 * masking matrix, compute_printer_light / printing_process, project,
 * scan_with_apd and the optimised APD inversion (color_processing.apd_to_xyz).
 *
 * Chain (colour, printed):
 *   linear Rec.709 -> XYZ -> smooth non-negative spectrum (2D xy LUT)
 *   -> per-layer exposure (spectrum . sensitivity, grey card normalised to the
 *      ISO exposure 12.5/ISO lux-seconds) -> log10 -> colour-masking matrix
 *   -> negative density via the datasheet curves -> negative transmittance
 *      (dyes + base) -> printer lamp balanced so the grey card prints at the
 *      print's aim density -> print exposure via print sensitivities
 *   -> print density -> transmittance under the projector lamp -> XYZ
 *   -> Bradford adapt projector white to D65 -> sRGB (gamut compress) -> encode.
 * Scan path (photo stocks): negative density -> Academy printing density scan
 *   -> inversion with a per-stock fitted matrix -> XYZ -> sRGB with roll-off.
 */
import { FILM_DATA } from "./data/films";
import type { RawFilm } from "./types";

export type Vec3 = [number, number, number];

// ---------------------------------------------------------------------------
// Spectral constants
// ---------------------------------------------------------------------------
const WL = FILM_DATA.shared.wavelengths; // 380..780 @ 10 nm
const N = WL.length;
const LN10 = Math.LN10;
const pow10 = (x: number) => Math.exp(x * LN10);
const log10 = (x: number) => Math.log(x) / LN10;

/** CIE 1931 2° standard observer, 380..780 nm @ 10 nm. */
const CMF: number[][] = [
  [0.001368, 0.000039, 0.00645], [0.004243, 0.00012, 0.02005], [0.01431, 0.000396, 0.06785],
  [0.04351, 0.00121, 0.2074], [0.13438, 0.004, 0.6456], [0.2839, 0.0116, 1.3856],
  [0.34828, 0.023, 1.74706], [0.3362, 0.038, 1.77211], [0.2908, 0.06, 1.6692],
  [0.19536, 0.09098, 1.28764], [0.09564, 0.13902, 0.81295], [0.03201, 0.20802, 0.46518],
  [0.0049, 0.323, 0.272], [0.0093, 0.503, 0.1582], [0.06327, 0.71, 0.07825],
  [0.1655, 0.862, 0.04216], [0.2904, 0.954, 0.0203], [0.43345, 0.99495, 0.00875],
  [0.5945, 0.995, 0.0039], [0.7621, 0.952, 0.0021], [0.9163, 0.87, 0.00165],
  [1.0263, 0.757, 0.0011], [1.0622, 0.631, 0.0008], [1.0026, 0.503, 0.00034],
  [0.85445, 0.381, 0.00019], [0.6424, 0.265, 0.00005], [0.4479, 0.175, 0.00002],
  [0.2835, 0.107, 0], [0.1649, 0.061, 0], [0.0874, 0.032, 0], [0.04677, 0.017, 0],
  [0.0227, 0.00821, 0], [0.011359, 0.004102, 0], [0.00579, 0.002091, 0], [0.002899, 0.001047, 0],
  [0.00144, 0.00052, 0], [0.00069, 0.000249, 0], [0.000332, 0.00012, 0], [0.000166, 0.00006, 0],
  [0.000083, 0.00003, 0], [0.000042, 0.000015, 0],
];

const wxc = (rows: number[][]) => Array.from({ length: N }, (_, w) => rows.map(r => r[w]));
const STATUS_A = wxc(FILM_DATA.shared.statusA);
const STATUS_M = wxc(FILM_DATA.shared.statusM);
const APD = wxc(FILM_DATA.shared.apd);
const DENSIOMETRY: Record<string, number[][]> = { status_a: STATUS_A, status_m: STATUS_M, apd: APD, absolute: STATUS_A };

/** Channel-dependent to channel-independent density (ACES ADX). */
const CDD_TO_CID = [
  [0.75573, 0.05901, 0.16134],
  [0.22197, 0.96928, 0.07406],
  [0.0223, -0.02829, 0.7646],
];
/** APD aim for a grey card in the scan path (upstream LAD_NEGATIVE). */
const LAD_NEGATIVE = [0.78, 0.84, 0.79];

const SRGB_TO_XYZ = [
  [0.4124564, 0.3575761, 0.1804375],
  [0.2126729, 0.7151522, 0.072175],
  [0.0193339, 0.119192, 0.9503041],
];
const XYZ_TO_SRGB = [
  [3.2404542, -1.5371385, -0.4985314],
  [-0.969266, 1.8760108, 0.041556],
  [0.0556434, -0.2040259, 1.0572252],
];
const D65: Vec3 = [0.95047, 1, 1.08883];
const BRADFORD = [
  [0.8951, 0.2664, -0.1614],
  [-0.7502, 1.7135, 0.0367],
  [0.0389, -0.0685, 1.0296],
];

// ---------------------------------------------------------------------------
// Small linear algebra
// ---------------------------------------------------------------------------
type M3 = number[][];
const mv = (m: M3, v: number[]) => m.map(r => r.reduce((s, x, j) => s + x * v[j], 0));
const mm = (a: M3, b: M3) => a.map(r => b[0].map((_, j) => r.reduce((s, x, k) => s + x * b[k][j], 0)));
const tr = (a: M3) => a[0].map((_, j) => a.map(r => r[j]));
function inv3(m: M3): M3 {
  const [a, b, c] = m[0], [d, e, f] = m[1], [g, h, i] = m[2];
  const A = e * i - f * h, B = -(d * i - f * g), C = d * h - e * g;
  const det = a * A + b * B + c * C;
  return [
    [A / det, -(b * i - c * h) / det, (b * f - c * e) / det],
    [B / det, (a * i - c * g) / det, -(a * f - c * d) / det],
    [C / det, -(a * h - b * g) / det, (a * e - b * d) / det],
  ];
}
/** (N x a)^T @ (N x b) -> a x b */
function tdot(A: number[][], B: number[][]): number[][] {
  const a = A[0].length, b = B[0].length;
  const out = Array.from({ length: a }, () => new Array(b).fill(0));
  for (let w = 0; w < A.length; w++) for (let i = 0; i < a; i++) for (let j = 0; j < b; j++) out[i][j] += A[w][i] * B[w][j];
  return out;
}
/** Solve SPD system by Gaussian elimination with partial pivoting (small n). */
function solve(Ain: number[][], bin: number[]): number[] {
  const n = bin.length, A = Ain.map(r => r.slice()), b = bin.slice();
  for (let k = 0; k < n; k++) {
    let p = k;
    for (let i = k + 1; i < n; i++) if (Math.abs(A[i][k]) > Math.abs(A[p][k])) p = i;
    [A[k], A[p]] = [A[p], A[k]]; [b[k], b[p]] = [b[p], b[k]];
    const piv = A[k][k] || 1e-300;
    for (let i = k + 1; i < n; i++) {
      const f = A[i][k] / piv;
      if (!f) continue;
      for (let j = k; j < n; j++) A[i][j] -= f * A[k][j];
      b[i] -= f * b[k];
    }
  }
  const x = new Array(n).fill(0);
  for (let i = n - 1; i >= 0; i--) {
    let s = b[i];
    for (let j = i + 1; j < n; j++) s -= A[i][j] * x[j];
    x[i] = s / (A[i][i] || 1e-300);
  }
  return x;
}

// ---------------------------------------------------------------------------
// Colour helpers (upstream color_processing.py)
// ---------------------------------------------------------------------------
/** Kang et al. CCT -> xy, as upstream CCT_to_xy. */
function cctToXy(cct: number): [number, number] {
  const c3 = cct ** 3, c2 = cct ** 2;
  const x = cct <= 7000
    ? -4.607e9 / c3 + 2.9678e6 / c2 + 0.09911e3 / cct + 0.244063
    : -2.0064e9 / c3 + 1.9018e6 / c2 + 0.24748e3 / cct + 0.23704;
  return [x, -3.0 * x * x + 2.87 * x - 0.275];
}
function cctToXyz(cct: number, Y = 1): Vec3 {
  const [x, y] = cctToXy(cct);
  return [(x / y) * Y, Y, ((1 - x - y) / y) * Y];
}

// ---------------------------------------------------------------------------
// Spectral upsampling: smooth non-negative spectra on a 33x33 xy grid
// (upstream xy_lut.py "Pure NNLS optimization": min |A s - XYZ|^2 + |D1 s|^2, s >= 0,
//  then scaled so sum(s @ CMF) = 1). Nodes are solved lazily and cached.
// ---------------------------------------------------------------------------
const RES = 33;
const specNodes: (Float64Array | null)[] = new Array(RES * RES).fill(null);
let nnlsQ: number[][] | null = null;

function nnls(Q: number[][], q: number[]): number[] {
  // Lawson-Hanson active set on the normal equations 1/2 s'Qs - q's.
  const n = q.length, s = new Array(n).fill(0), P = new Array(n).fill(false);
  const grad = () => q.map((qi, i) => qi - Q[i].reduce((a, v, j) => a + v * s[j], 0));
  const subSolve = () => {
    const idx = P.map((p, i) => (p ? i : -1)).filter(i => i >= 0);
    const z = new Array(n).fill(0);
    const sol = solve(idx.map(i => idx.map(j => Q[i][j])), idx.map(i => q[i]));
    idx.forEach((i, k) => (z[i] = sol[k]));
    return { z, idx };
  };
  for (let outer = 0; outer < 3 * n; outer++) {
    const w = grad();
    let j = -1, best = 1e-12;
    for (let i = 0; i < n; i++) if (!P[i] && w[i] > best) { best = w[i]; j = i; }
    if (j < 0) break;
    P[j] = true;
    for (let inner = 0; inner < 3 * n; inner++) {
      const { z, idx } = subSolve();
      if (idx.every(i => z[i] > 0)) { for (let i = 0; i < n; i++) s[i] = z[i]; break; }
      let alpha = Infinity;
      for (const i of idx) if (z[i] <= 0) alpha = Math.min(alpha, s[i] / (s[i] - z[i]));
      for (let i = 0; i < n; i++) s[i] += alpha * (z[i] - s[i]);
      for (const i of idx) if (s[i] <= 1e-14) { P[i] = false; s[i] = 0; }
    }
  }
  return s;
}

function specNode(i: number, j: number): Float64Array {
  const k = i * RES + j;
  const cached = specNodes[k];
  if (cached) return cached;
  const x = i / (RES - 1), y = j / (RES - 1);
  let s: number[];
  if (x + y > 1 || y <= 0) {
    s = new Array(N).fill(1);
  } else {
    if (!nnlsQ) {
      // Q = A'A + D1'D1, where A = CMF' and D1 = I - shift (upstream smoothness_loss_factor = 1)
      const Q = Array.from({ length: N }, (_, a) => Array.from({ length: N }, (_, b) => CMF[a][0] * CMF[b][0] + CMF[a][1] * CMF[b][1] + CMF[a][2] * CMF[b][2]));
      for (let a = 0; a < N; a++) {
        Q[a][a] += a === 0 ? 1 : 2; // D1'D1 diagonal: row a contributes (s_a - s_{a+1}); last row is s_{N-1}
        if (a + 1 < N) { Q[a][a + 1] -= 1; Q[a + 1][a] -= 1; }
      }
      nnlsQ = Q;
    }
    const t = [x / y, 1, (1 - x - y) / y];
    const q = CMF.map(c => c[0] * t[0] + c[1] * t[1] + c[2] * t[2]);
    s = nnls(nnlsQ, q);
  }
  let S = 0;
  for (let w = 0; w < N; w++) S += s[w] * (CMF[w][0] + CMF[w][1] + CMF[w][2]);
  const out = new Float64Array(N);
  if (S > 1e-12) for (let w = 0; w < N; w++) out[w] = s[w] / S;
  specNodes[k] = out;
  return out;
}

/**
 * Barycentric lookup in the xy chromaticity grid, scaled by S = X+Y+Z
 * (upstream apply_2d_lut). `node(i, j)` returns the k-vector stored at a node.
 */
function apply2d(XYZ: ArrayLike<number>, node: (i: number, j: number) => ArrayLike<number>, out: Float64Array): Float64Array {
  const S = XYZ[0] + XYZ[1] + XYZ[2];
  const k = out.length;
  if (S < 1e-12) { out.fill(0); return out; }
  const sc = (RES - 1) / S;
  const r = XYZ[0] * sc, g = XYZ[1] * sc;
  const ri = Math.min(Math.max(Math.floor(r), 0), RES - 2), gi = Math.min(Math.max(Math.floor(g), 0), RES - 2);
  const rf = r - Math.floor(r), gf = g - Math.floor(g);
  const a = node(ri + 1, gi), b = node(ri, gi + 1);
  if (rf + gf <= 1) {
    const c = node(ri, gi), sf = 1 - rf - gf;
    for (let ch = 0; ch < k; ch++) out[ch] = (a[ch] * rf + b[ch] * gf + c[ch] * sf) * S;
  } else {
    const c = node(ri + 1, gi + 1), sf = rf + gf - 1, r2 = 1 - gf, g2 = 1 - rf;
    for (let ch = 0; ch < k; ch++) out[ch] = (a[ch] * r2 + b[ch] * g2 + c[ch] * sf) * S;
  }
  return out;
}

const spectrumOf = (XYZ: Vec3) => Array.from(apply2d(XYZ, specNode, new Float64Array(N)));

// ---------------------------------------------------------------------------
// 1D helpers: PCHIP, np.gradient, gaussian filter
// ---------------------------------------------------------------------------
function gradient(y: number[], x: number[]): number[] {
  const n = y.length, g = new Array(n);
  g[0] = (y[1] - y[0]) / (x[1] - x[0]);
  g[n - 1] = (y[n - 1] - y[n - 2]) / (x[n - 1] - x[n - 2]);
  for (let i = 1; i < n - 1; i++) {
    const hd = x[i] - x[i - 1], hs = x[i + 1] - x[i];
    g[i] = (hd * hd * y[i + 1] - hs * hs * y[i - 1] + (hs * hs - hd * hd) * y[i]) / (hs * hd * (hd + hs));
  }
  return g;
}

/** scipy PchipInterpolator slopes. */
function pchipSlopes(x: number[], y: number[]): number[] {
  const n = x.length, h: number[] = [], m: number[] = [];
  for (let i = 0; i < n - 1; i++) { h.push(x[i + 1] - x[i]); m.push((y[i + 1] - y[i]) / h[i]); }
  if (n === 2) return [m[0], m[0]];
  const d = new Array(n).fill(0);
  for (let k = 1; k < n - 1; k++) {
    if (m[k - 1] * m[k] <= 0) { d[k] = 0; continue; }
    const w1 = 2 * h[k] + h[k - 1], w2 = h[k] + 2 * h[k - 1];
    d[k] = (w1 + w2) / (w1 / m[k - 1] + w2 / m[k]);
  }
  const edge = (h0: number, h1: number, m0: number, m1: number) => {
    let e = ((2 * h0 + h1) * m0 - h0 * m1) / (h0 + h1);
    if (Math.sign(e) !== Math.sign(m0)) e = 0;
    else if (Math.sign(m0) !== Math.sign(m1) && Math.abs(e) > 3 * Math.abs(m0)) e = 3 * m0;
    return e;
  };
  d[0] = edge(h[0], h[1], m[0], m[1]);
  d[n - 1] = edge(h[n - 2], h[n - 3], m[n - 2], m[n - 3]);
  return d;
}
/** Evaluate PCHIP; outside the data range continue linearly with the end slope. */
function pchipEval(x: number[], y: number[], d: number[], xq: number): number {
  const n = x.length;
  if (xq <= x[0]) return y[0] + d[0] * (xq - x[0]);
  if (xq >= x[n - 1]) return y[n - 1] + d[n - 1] * (xq - x[n - 1]);
  let lo = 0, hi = n - 1;
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (x[mid] <= xq) lo = mid; else hi = mid; }
  const hh = x[hi] - x[lo], t = (xq - x[lo]) / hh, t2 = t * t, t3 = t2 * t;
  return (2 * t3 - 3 * t2 + 1) * y[lo] + (t3 - 2 * t2 + t) * hh * d[lo] + (-2 * t3 + 3 * t2) * y[hi] + (t3 - t2) * hh * d[hi];
}
/** np.interp: clamped linear interpolation (xs ascending). */
function interp(xs: number[], ys: number[], v: number): number {
  const n = xs.length;
  if (v <= xs[0]) return ys[0];
  if (v >= xs[n - 1]) return ys[n - 1];
  let lo = 0, hi = n - 1;
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (xs[mid] <= v) lo = mid; else hi = mid; }
  return ys[lo] + ((ys[hi] - ys[lo]) * (v - xs[lo])) / (xs[hi] - xs[lo] || 1);
}
/** scipy.ndimage.gaussian_filter1d with mode "reflect". */
function gaussian1d(v: number[], sigma: number): number[] {
  const r = Math.floor(4 * sigma + 0.5), k: number[] = [];
  for (let i = -r; i <= r; i++) k.push(Math.exp((-0.5 * i * i) / (sigma * sigma)));
  const ks = k.reduce((a, b) => a + b, 0), n = v.length;
  const at = (i: number) => {
    while (i < 0 || i >= n) i = i < 0 ? -i - 1 : 2 * n - i - 1;
    return v[i];
  };
  return v.map((_, i) => k.reduce((s, kv, j) => s + kv * at(i + j - r), 0) / ks);
}

/** Split one density curve into three layers at its local extrema (upstream construct_spectral_density). */
function constructSpectralDensity(ref: number[], sigma: number): number[][] {
  const argIn = (lo: number, hi: number, best: (a: number, b: number) => boolean) => {
    let bi = -1;
    for (let w = 0; w < N; w++) if (WL[w] >= lo && WL[w] <= hi && (bi < 0 || best(ref[w], ref[bi]))) bi = w;
    return WL[bi];
  };
  const max = (a: number, b: number) => a > b, min = (a: number, b: number) => a < b;
  const red = argIn(600, Math.min(750, WL[N - 1]), max), green = argIn(500, 600, max), blue = argIn(Math.max(400, WL[0]), 500, max);
  const bg = argIn(blue, green, min), gr = argIn(green, red, min);
  const f = [
    WL.map(w => (gr <= w ? 1 : 0)),
    WL.map(w => (bg < w && w < gr ? 1 : 0)),
    WL.map(w => (w <= bg ? 1 : 0)),
  ].map(row => gaussian1d(row, sigma / 10));
  return WL.map((_, w) => [f[0][w] * ref[w], f[1][w] * ref[w], f[2][w] * ref[w]]);
}

const PRINTER_LIGHT_APD = FILM_DATA.shared.printerLightApd;
const PRINTER_LIGHTS = constructSpectralDensity(PRINTER_LIGHT_APD, 5);

// ---------------------------------------------------------------------------
// Film profiles (upstream FilmSpectral.__init__)
// ---------------------------------------------------------------------------
const GRID = 1024;

interface Profile {
  raw: RawFilm;
  bw: boolean;
  c: number;
  sens: number[][];      // N x c linear sensitivity
  x0: number; dx: number; // uniform log-exposure grid
  curves: Float64Array[]; // density per layer on the grid (d-min removed, layer activations)
  logHref: number[];
  Href: number[];
  dRef: number[];
  sd: number[][];        // N x c spectral density per unit activation
  dMinSd: number[];      // N
  dRefSd: number[];      // N
  masking: M3 | null;    // log-exposure colour masking matrix
  expNodes: (Float64Array | null)[]; // per-stock 2D exposure LUT nodes
}

/** Logistic shoulder so curves keep rolling off past the datasheet's last point. */
function extendCurve(xs: number[], ys: number[], height = 3) {
  const dy = gradient(ys, xs);
  const gamma = Math.max(...dy);
  const endGamma = dy.slice(-4).reduce((a, b) => a + b, 0) / Math.min(4, dy.length);
  const step = (xs[xs.length - 1] - xs[0]) / xs.length;
  const count = Math.floor((1.5 * height) / gamma / step);
  if (!(count > 2)) return;
  const lx = Array.from({ length: count }, (_, i) => (i * count * step) / (count - 1));
  const ly = lx.map(x => height / (1 + Math.exp(((-4 * gamma) / height) * x)));
  const der = gradient(ly, lx);
  let idx = 0;
  for (let i = 1; i < der.length; i++) if (Math.abs(der[i] - endGamma) < Math.abs(der[idx] - endGamma)) idx = i;
  const ox = xs[xs.length - 1] - lx[idx], oy = ys[ys.length - 1] - ly[idx];
  for (let i = idx + 1; i < lx.length; i++) { xs.push(lx[i] + ox); ys.push(ly[i] + oy); }
}

const profiles = new Map<string, Profile>();

function curveAt(p: Profile, ch: number, logE: number): number {
  const c = p.curves[ch];
  const pos = (logE - p.x0) / p.dx;
  if (pos <= 0) return c[0];
  if (pos >= GRID - 1) return c[GRID - 1];
  const i = Math.floor(pos), f = pos - i;
  return c[i] + f * (c[i + 1] - c[i]);
}
const gridX = (p: Profile) => Array.from({ length: GRID }, (_, i) => p.x0 + i * p.dx);

function getProfile(id: string): Profile {
  const hit = profiles.get(id);
  if (hit) return hit;
  const raw = FILM_DATA.films[id];
  if (!raw) throw new Error(`Unknown film ${id}`);
  const bw = raw.densityMeasure === "bw";
  const c = raw.curves.length;
  let xs = raw.curves.map(cv => cv.map(p => p[0]));
  const ys = raw.curves.map(cv => cv.map(p => p[1]));

  // Middle-grey exposure: ISO speed (12.5 / ISO lux-seconds), else the aim density for B&W
  let logHref: number[] | null = null;
  if (raw.iso) logHref = new Array(c).fill(log10(12.5 / raw.iso));
  else if (bw && raw.lad) logHref = raw.lad.map((a, ch) => {
    const pts = ys[ch].map((d, k) => [d, xs[ch][k]]).sort((p, q) => p[0] - q[0]);
    return interp(pts.map(q => q[0]), pts.map(q => q[1]), a);
  });

  const sens = WL.map((_, w) => raw.logSensitivity.map(ls => pow10(ls[w])));

  if (raw.exposureBase !== 10 && logHref) {
    const lh = logHref;
    xs = xs.map((x, ch) => x.map(v => v * log10(raw.exposureBase) + lh[ch]));
  }
  if (raw.densityMeasure === "status_m" || bw) for (let ch = 0; ch < c; ch++) extendCurve(xs[ch], ys[ch]);

  const lo = Math.min(...xs.map(x => x[0])), hi = Math.max(...xs.map(x => x[x.length - 1]));
  const dx = (hi - lo) / (GRID - 1);
  let curves = xs.map((x, ch) => {
    const d = pchipSlopes(x, ys[ch]);
    const out = new Float64Array(GRID);
    for (let i = 0; i < GRID; i++) out[i] = pchipEval(x, ys[ch], d, lo + i * dx);
    return out;
  });
  const dMin = curves.map(cv => Math.min(...cv));
  curves = curves.map((cv, ch) => cv.map(v => v - dMin[ch]));

  const p: Profile = {
    raw, bw, c, sens, x0: lo, dx, curves, logHref: logHref ?? [], Href: [], dRef: [],
    sd: [], dMinSd: [], dRefSd: [], masking: null, expNodes: new Array(RES * RES).fill(null),
  };

  if (bw) {
    p.sd = WL.map(() => [1]);
    p.dMinSd = WL.map(() => dMin[0]);
    p.dRef = p.logHref.map((lh, ch) => curveAt(p, ch, lh));
    p.dRefSd = WL.map(() => p.dRef[0] + dMin[0]);
  } else {
    const dens = DENSIOMETRY[raw.densityMeasure];
    let dMinSd = raw.dMinSd ? raw.dMinSd.slice() : new Array(N).fill(0);
    let sd: number[][];
    if (raw.spectralDensity) sd = WL.map((_, w) => raw.spectralDensity!.map(l => l[w]));
    else {
      const ref = raw.dRefSd!;
      sd = constructSpectralDensity(ref.map((v, w) => v - dMinSd[w]), 25);
    }
    // Unit layer activation reads density 1 on the stock's densitometer
    const norm = [0, 1, 2].map(j => sd.reduce((s, row, w) => s + row[j] * dens[w][j], 0));
    sd = sd.map(row => row.map((v, j) => v / norm[j]));

    // Measured (status) density curves -> per-layer activations
    const statusMatrix = raw.densityMeasure === "status_m"
      ? inv3(mm(tdot(APD, sd), tr(CDD_TO_CID)))
      : inv3(tdot(dens, sd));
    const grid = curves;
    const conv = [new Float64Array(GRID), new Float64Array(GRID), new Float64Array(GRID)];
    for (let i = 0; i < GRID; i++) {
      const v = mv(statusMatrix, [grid[0][i], grid[1][i], grid[2][i]]);
      conv[0][i] = v[0]; conv[1][i] = v[1]; conv[2][i] = v[2];
    }
    // Deviation: keep layer activations non-decreasing with exposure. Unmixing
    // status densities can leave a tiny dip in a layer's toe (datasheet noise),
    // which would make deep shadows get darker as exposure rises.
    // Positive (slide/instant) stocks get denser with less light, so for them keep
    // activations non-increasing instead.
    const positive = raw.filmType === "positive";
    for (const cv of conv) for (let i = 1; i < GRID; i++) {
      if (positive ? cv[i] > cv[i - 1] : cv[i] < cv[i - 1]) cv[i] = cv[i - 1];
    }
    p.curves = conv;
    const sm2 = inv3(tdot(dens, sd));
    const measuredBase = [0, 1, 2].map(j => dMinSd.reduce((s, v, w) => s + v * dens[w][j], 0));
    const corr = mv(sm2, dMin.map((v, j) => v - measuredBase[j]));
    dMinSd = dMinSd.map((v, w) => v + sd[w][0] * corr[0] + sd[w][1] * corr[1] + sd[w][2] * corr[2]);
    p.sd = sd;
    p.dMinSd = dMinSd;

    if (!logHref) {
      // Print stock: aim density so a grey card projects at 18% under a 6504 K lamp
      const lad = computeLad(p, 0.18);
      const x = gridX(p);
      p.logHref = lad.map((a, ch) => {
        const pts = Array.from(p.curves[ch], (d, k) => [d, x[k]]).sort((u, v) => u[0] - v[0]);
        return interp(pts.map(q => q[0]), pts.map(q => q[1]), a);
      });
    }
    p.dRef = p.logHref.map((lh, ch) => curveAt(p, ch, lh));
    p.dRefSd = WL.map((_, w) => sd[w][0] * p.dRef[0] + sd[w][1] * p.dRef[1] + sd[w][2] * p.dRef[2] + dMinSd[w]);

    if (raw.densityMeasure === "status_m") {
      const cm = raw.colorMasking ?? 1;
      const Minv = inv3(mm(tdot(APD, sd), tr(CDD_TO_CID)));
      const norm3 = Minv.map(r => r.map(v => v / r.reduce((a, b) => a + b, 0)));
      p.masking = norm3.map((r, i) => r.map((v, j) => (1 - cm) * (i === j ? 1 : 0) + cm * v));
    }
  }
  p.Href = p.logHref.map(pow10);
  profiles.set(id, p);
  return p;
}

/** Densities whose projection under a 6504 K lamp gives a neutral of luminance Y (upstream compute_lad). */
function computeLad(p: Profile, Y: number): number[] {
  const light = spectrumOf(cctToXyz(6504));
  const out = WL.map((_, w) => CMF[w].map(v => v * light[w] * pow10(-p.dMinSd[w])));
  const target = cctToXyz(6504, Y);
  let x = [0, 0, 0];
  for (let it = 0; it < 60; it++) {
    const T = WL.map((_, w) => pow10(-(p.sd[w][0] * x[0] + p.sd[w][1] * x[1] + p.sd[w][2] * x[2])));
    const f = [0, 1, 2].map(k => T.reduce((s, t, w) => s + t * out[w][k], 0) - target[k]);
    const J = [0, 1, 2].map(k => [0, 1, 2].map(j => T.reduce((s, t, w) => s - LN10 * p.sd[w][j] * t * out[w][k], 0)));
    const dx = solve(J, f.map(v => -v));
    x = x.map((v, j) => v + dx[j]);
    if (Math.max(...dx.map(Math.abs)) < 1e-10) break;
  }
  return x;
}

// ---------------------------------------------------------------------------
// Pipeline stages
// ---------------------------------------------------------------------------
const GREY_XYZ: Vec3 = [D65[0] * 0.18, D65[1] * 0.18, D65[2] * 0.18];

const nodeFns = new WeakMap<Profile, (i: number, j: number) => Float64Array>();
function expNode(p: Profile) {
  let fn = nodeFns.get(p);
  if (!fn) {
    fn = (i: number, j: number) => {
      const k = i * RES + j;
      let v = p.expNodes[k];
      if (!v) {
        const s = specNode(i, j);
        v = new Float64Array(p.c);
        for (let ch = 0; ch < p.c; ch++) { let a = 0; for (let w = 0; w < N; w++) a += s[w] * p.sens[w][ch]; v[ch] = a; }
        p.expNodes[k] = v;
      }
      return v;
    };
    nodeFns.set(p, fn);
  }
  return fn;
}

const xyzScratch = new Float64Array(3), leScratch = new Float64Array(3);
/**
 * Scene XYZ -> layer densities (upstream input_transform, scene WB = grey card, colour masking on).
 * `flash` (Print Lab pre-flash): a uniform exposure per layer added to every point of the frame.
 */
function exposeNegative(p: Profile, XYZ: ArrayLike<number>, expComp: number, out: Float64Array, tmp: Float64Array, corr: number[], flash?: number[] | null) {
  xyzScratch[0] = Math.max(0, XYZ[0]); xyzScratch[1] = Math.max(0, XYZ[1]); xyzScratch[2] = Math.max(0, XYZ[2]);
  apply2d(xyzScratch, expNode(p), tmp);
  const le = leScratch;
  if (flash) for (let ch = 0; ch < p.c; ch++) le[ch] = log10(Math.max(tmp[ch] * corr[ch] * expComp + flash[ch], 1e-16));
  else for (let ch = 0; ch < p.c; ch++) le[ch] = log10(Math.max(tmp[ch] * corr[ch] * expComp, 1e-16));
  const m = p.masking;
  if (m) {
    const a = m[0][0] * le[0] + m[0][1] * le[1] + m[0][2] * le[2];
    const b = m[1][0] * le[0] + m[1][1] * le[1] + m[1][2] * le[2];
    const c = m[2][0] * le[0] + m[2][1] * le[1] + m[2][2] * le[2];
    out[0] = curveAt(p, 0, a); out[1] = curveAt(p, 1, b); out[2] = curveAt(p, 2, c);
  } else for (let ch = 0; ch < p.c; ch++) out[ch] = curveAt(p, ch, le[ch]);
  return out;
}

function exposureCorrection(p: Profile): number[] {
  const ref = apply2d(GREY_XYZ, expNode(p), new Float64Array(p.c));
  return p.Href.map((h, ch) => h / ref[ch]);
}

/**
 * Printer lamp balanced so the negative's grey card hits the print's aim exposure (compute_printer_light).
 * `flash` (print pre-flash, per layer) is exposure the print gets anyway, so the lamp supplies the rest.
 */
function printerLight(neg: Profile, prt: Profile, lights: Vec3, flash?: number[] | null): number[] {
  const target = prt.Href.map((h, k) => h * 2 ** lights[k] - (flash ? flash[k] : 0));
  const reduced = WL.map((_, w) => PRINTER_LIGHTS[w].map(v => v * pow10(-neg.dRefSd[w])));
  const A = tdot(prt.sens, reduced); // 3x3: print layer k exposure per unit of lamp j
  const f = mv(inv3(A), target);
  return WL.map((_, w) => PRINTER_LIGHTS[w][0] * f[0] + PRINTER_LIGHTS[w][1] * f[1] + PRINTER_LIGHTS[w][2] * f[2]);
}

/** N x 3 rows -> flat Float64Array, scaled. */
function flat3(rows: number[][], k: number): Float64Array {
  const out = new Float64Array(N * 3);
  rows.forEach((r, w) => { out[w * 3] = r[0] * k; out[w * 3 + 1] = r[1] * k; out[w * 3 + 2] = r[2] * k; });
  return out;
}

// OkLab (Ottosson), XYZ D65 based, for upstream's sat_adjust
const OK_M1 = [[0.8189330101, 0.3618667424, -0.1288597137], [0.0329845436, 0.9293118715, 0.0361456387], [0.0482003018, 0.2643662691, 0.633851707]];
const OK_M2 = [[0.2104542553, 0.793617785, -0.0040720468], [1.9779984951, -2.428592205, 0.4505937099], [0.0259040371, 0.7827717662, -0.808675766]];
const OK_M1i = inv3(OK_M1), OK_M2i = inv3(OK_M2);
/** Upstream output_color_transform sat_adjust: scale OkLab a/b. */
function saturate(xyz: number[], k: number): number[] {
  if (k === 1) return xyz;
  const lab = mv(OK_M2, mv(OK_M1, xyz).map(Math.cbrt));
  lab[1] *= k; lab[2] *= k;
  return mv(OK_M1i, mv(OK_M2i, lab).map(v => v * v * v));
}

function toDisplay(XYZ: number[], sat: number, rolloff: boolean): Vec3 {
  const xyz = saturate(XYZ, sat);
  const X = xyz[0], Y0 = xyz[1], Z = xyz[2], M = XYZ_TO_SRGB;
  let r = M[0][0] * X + M[0][1] * Y0 + M[0][2] * Z;
  let g = M[1][0] * X + M[1][1] * Y0 + M[1][2] * Z;
  let b = M[2][0] * X + M[2][1] * Y0 + M[2][2] * Z;
  // upstream compress_gamut (0.99) + luminance restore
  const a = Math.max(r, g, b);
  if (a > 0) {
    r = a - Math.min(0.99, Math.max(0, (a - r) / a)) * a;
    g = a - Math.min(0.99, Math.max(0, (a - g) / a)) * a;
    b = a - Math.min(0.99, Math.max(0, (a - b) / a)) * a;
  } else { r = g = b = a; }
  const Y1 = SRGB_TO_XYZ[1][0] * r + SRGB_TO_XYZ[1][1] * g + SRGB_TO_XYZ[1][2] * b;
  if (Y1 > 1e-12) { const k = Math.max(0, Y0) / Y1; r *= k; g *= k; b *= k; } else { r = g = b = 0; }
  if (rolloff) { r = r / (r + 1); g = g / (g + 1); b = b / (b + 1); }
  return [encodeSrgb(Math.min(1, Math.max(0, r))), encodeSrgb(Math.min(1, Math.max(0, g))), encodeSrgb(Math.min(1, Math.max(0, b)))];
}
const encodeSrgb = (v: number) => (v <= 0.0031308 ? 12.92 * v : 1.055 * Math.pow(v, 1 / 2.4) - 0.055);

// ---------------------------------------------------------------------------
// Stocks (negative + print/scan combinations)
// ---------------------------------------------------------------------------
export const FILM_STOCKS = {
  "kodak5219-2383": { negative: "kodak5219", print: "kodak2383", saturation: 1 },
  "kodak5207-2383": { negative: "kodak5207", print: "kodak2383", saturation: 1 },
  "kodak5213-2383": { negative: "kodak5213", print: "kodak2383", saturation: 1 },
  "kodak5203-2393": { negative: "kodak5203", print: "kodak2393", saturation: 1 },
  "fujiEterna500-3513di": { negative: "fujiEterna500", print: "fuji3513di", saturation: 1 },
  // Scans: upstream's APD scan + inversion loses chroma to dye cross-absorption;
  // like a lab scan we restore it with upstream's sat_adjust, set per stock.
  "kodakPortra400-scan": { negative: "kodakPortra400", print: null, saturation: 1.3 },
  "kodakPortra160-scan": { negative: "kodakPortra160", print: null, saturation: 1.25 },
  "kodakGold200-scan": { negative: "kodakGold200", print: null, saturation: 1.4 },
  "kodakEktar100-scan": { negative: "kodakEktar100", print: null, saturation: 1.6 },
  "fujiPro400h-scan": { negative: "fujiPro400h", print: null, saturation: 1.2 },
  "fujiSuperiaXtra400-scan": { negative: "fujiSuperiaXtra400", print: null, saturation: 1.4 },
  "kodakTriX400-2302": { negative: "kodakTriX400", print: "kodak2302", saturation: 0 },
  "kodak5222-2302": { negative: "kodak5222", print: "kodak2302", saturation: 0 },
  // More cinema negatives on the 2383 projection print
  "kodak5277-2383": { negative: "kodak5277", print: "kodak2383", saturation: 1 },
  "kodak5293-2383": { negative: "kodak5293", print: "kodak2383", saturation: 1 },
  "kodakExr5248-2383": { negative: "kodakExr5248", print: "kodak2383", saturation: 1 },
  "kodak5247ii-2383": { negative: "kodak5247ii", print: "kodak2383", saturation: 1 },
  "kodak5250-2383": { negative: "kodak5250", print: "kodak2383", saturation: 1 },
  "kodak5206-2383": { negative: "kodak5206", print: "kodak2383", saturation: 1 },
  "fujiEterna500Vivid-3513di": { negative: "fujiEterna500Vivid", print: "fuji3513di", saturation: 1 },
  // More photo negatives, lab scanned
  "kodakPortra800-scan": { negative: "kodakPortra800", print: null, saturation: 1.3 },
  "kodakUltramax400-scan": { negative: "kodakUltramax400", print: null, saturation: 1.4 },
  "fujiC200-scan": { negative: "fujiC200", print: null, saturation: 1.35 },
  "fujiReala-scan": { negative: "fujiReala", print: null, saturation: 1.3 },
  "fujiPro160c-scan": { negative: "fujiPro160c", print: null, saturation: 1.35 },
  "fujiPro160s-scan": { negative: "fujiPro160s", print: null, saturation: 1.2 },
  "fujiNatura1600-scan": { negative: "fujiNatura1600", print: null, saturation: 1.3 },
  "agfaVista100-scan": { negative: "agfaVista100", print: null, saturation: 1.4 },
  // Photo negatives printed on paper
  "kodakPortra400-endura": { negative: "kodakPortra400", print: "kodakEndura", saturation: 1 },
  "fujiPro400h-dp2": { negative: "fujiPro400h", print: "fujiCaDp2", saturation: 1 },
  // Slide and instant film, viewed directly (no print or scan)
  "fujiVelvia50-slide": { negative: "fujiVelvia50", print: null, reversal: true, saturation: 1 },
  "fujiProvia100f-slide": { negative: "fujiProvia100f", print: null, reversal: true, saturation: 1 },
  "kodakEktachrome100d-slide": { negative: "kodakEktachrome100d", print: null, reversal: true, saturation: 1 },
  "kodachrome64-slide": { negative: "kodachrome64", print: null, reversal: true, saturation: 1 },
  "fujiInstax-slide": { negative: "fujiInstax", print: null, reversal: true, saturation: 1 },
  "fujiFp100c-slide": { negative: "fujiFp100c", print: null, reversal: true, saturation: 1 },
  "kodakAerochrome-slide": { negative: "kodakAerochrome", print: null, reversal: true, saturation: 1 },
} as const satisfies Record<string, { negative: string; print: string | null; saturation: number; reversal?: boolean }>;

export type FilmStockId = keyof typeof FILM_STOCKS;

export interface FilmOptions {
  /** Exposure compensation in stops. */
  exposure?: number;
  /** Printer light offsets in stops (R, G, B); for scans, scanner balance offsets. */
  printerLights?: Vec3;
  /**
   * How much of the stock's native colour crossover along the grey scale to keep
   * (0 = greys neutral at every exposure, 1 = exactly what the datasheets give).
   * The grey card itself is always balanced to D65.
   */
  crossover?: number;
  /** OkLab chroma scale applied to the projected/scanned result (upstream sat_adjust). Defaults per stock. */
  saturation?: number;
  // ---- Print Lab (see resolveChain and docs/LAB.md) ----
  /** Camera negative to use instead of the stock's own (film data id). */
  negative?: string;
  /** Print stock instead of the stock's own; null = lab scan. */
  print?: string | null;
  /** Development in stops: +1/+2 push (rated faster, developed longer), -1 pull. */
  push?: number;
  /** 0..1 bleach bypass on the print: silver left in with the dyes. */
  bleach?: number;
  /** 0..1 pre-flash of the negative (uniform exposure before the shot). */
  flashNeg?: number;
  /** 0..1 pre-flash of the print stock. */
  flashPrint?: number;
  /** Overall print density in printer points (+ = darker print). */
  printDensity?: number;
  /** Printer light trims in points per lamp (R, G, B; + red light = more cyan, and so on). */
  printTrims?: Vec3;
}

/** Default share of native highlight/shadow crossover kept (see FilmOptions.crossover). */
export const PRINT_LAB_DOC = "docs/LAB.md#print-lab";

// ---------------------------------------------------------------------------
// Print Lab: any negative through any print, with processing options.
// The physics behind each option is written up in docs/LAB.md ("Print Lab").
// ---------------------------------------------------------------------------
/** Colour print stocks (projection prints and colour papers). */
export const COLOR_PRINTS = ["kodak2383", "kodak2393", "fuji3513di", "kodakEndura", "fujiCaDp2"] as const;
/** The black-and-white print stock. */
export const BW_PRINT = "kodak2302";
/** Camera negatives Print Lab can print: every colour and B&W negative in the data (slides are viewed directly). */
export const PRINT_LAB_NEGATIVES: string[] = Object.values(FILM_DATA.films)
  .filter(f => f.stage === "camera" && f.filmType === "negative").map(f => f.id);
export const isBwFilm = (id: string) => FILM_DATA.films[id]?.densityMeasure === "bw";

/** One printer point = 1/12 stop of printer light (about 0.025 log exposure): scale 2^(points/12). */
export const POINT_STOPS = 1 / 12;
/**
 * Development (push/pull). Kodak's ECN-2 push/pull guidance gives developer
 * times of 150 s (pull 1), 180 s (normal), 220 s (push 1) and 280 s (push 2).
 * Gamma grows with development time and saturates; we use the classic
 * first-order growth gamma(t) = g_inf (1 - exp(-t / tau)) with tau = 180 s and
 * normalise to normal development, giving x0.89 / x1.12 / x1.25. Pushing also
 * gains some toe speed (log E per stop) and a little fog; pulling loses toe speed.
 */
export const DEV_TIMES_S: Record<number, number> = { [-1]: 150, 0: 180, 1: 220, 2: 280 };
const DEV_TAU = 180;
export const devGamma = (push: number) => {
  const t = DEV_TIMES_S[push] ?? 180;
  return (1 - Math.exp(-t / DEV_TAU)) / (1 - Math.exp(-180 / DEV_TAU));
};
export const PUSH_MODEL = { pushSpeed: 0.2, pullSpeed: 0.15, pushFog: 0.03 } as const;
/** Pre-flash at full strength, as a fraction of the grey card's exposure on that stock. */
export const FLASH_NEG_MAX = 0.1, FLASH_PRINT_MAX = 0.05;
/** Retained silver at full bleach bypass: neutral density per unit of mean print dye density. */
export const SILVER_PER_DYE = 0.4;

/** A resolved chain: which negative goes through which print (null = lab scan). */
interface ChainDef { negative: string; print: string | null; saturation: number; reversal?: boolean }

/** The negative + print a stock and its Print Lab options come to (invalid pairs are corrected, never thrown). */
export function resolveChain(stock: FilmStockId, opts: FilmOptions = {}): ChainDef {
  const def = FILM_STOCKS[stock] as ChainDef;
  if (opts.negative === undefined && opts.print === undefined) return def;
  const negId = opts.negative && PRINT_LAB_NEGATIVES.includes(opts.negative) ? opts.negative : def.negative;
  // Slides can't be printed this way: a reversal look with no negative picked stays a slide
  if (def.reversal && negId === def.negative) return def;
  const bw = isBwFilm(negId);
  let print: string | null;
  if (opts.print !== undefined) print = opts.print;
  else if (negId === def.negative) print = def.print;
  else print = bw ? BW_PRINT : def.reversal || def.print === BW_PRINT ? "kodak2383" : def.print;
  if (bw) print = BW_PRINT;
  else if (print !== null && !(COLOR_PRINTS as readonly string[]).includes(print)) print = "kodak2383";
  if (negId === def.negative && print === def.print) return def;
  const saturation = bw ? 0 : print ? 1 : ((FILM_STOCKS as Record<string, ChainDef>)[`${negId}-scan`]?.saturation ?? 1.3);
  return { negative: negId, print, saturation };
}

/**
 * Developed negative: push/pull changes how far development goes, which scales
 * the density formed above base (gamma), moves the toe (effective speed) and,
 * pushed, adds a little fog. Pull lowers gamma and gives back toe speed.
 */
function developed(neg: Profile, push: number): Profile {
  if (!push) return neg;
  const M = PUSH_MODEL;
  const g = devGamma(push);
  const shift = push > 0 ? M.pushSpeed * push : M.pullSpeed * push;
  const fog = push > 0 ? M.pushFog * push : 0;
  const curves = neg.curves.map((_, ch) => {
    const out = new Float64Array(GRID);
    for (let i = 0; i < GRID; i++) out[i] = g * curveAt(neg, ch, neg.x0 + i * neg.dx + shift) + fog;
    return out;
  });
  return { ...neg, curves };
}

export const DEFAULT_CROSSOVER = 0.25;

/**
 * Exposure-dependent grey balance. Measures what a grey card turns into from
 * -12 to +10 stops, and builds a von Kries (Bradford) correction indexed by
 * output luminance that pulls each of those greys toward D65. At the grey card
 * itself the correction is full (like a timer/scanner balance on a grey card);
 * away from it only (1 - keep) of the drift is removed.
 */
function neutralAxis(runXyz: (rgb: Vec3) => Vec3, keep: number): (xyz: Vec3) => Vec3 {
  const Binv = inv3(BRADFORD), lw = mv(BRADFORD, D65);
  const logGain = (xyz: Vec3) => { const l = mv(BRADFORD, xyz); return l.map((v, i) => Math.log((lw[i] * xyz[1]) / Math.max(v, 1e-12))); };
  const grey = logGain(runXyz([0.18, 0.18, 0.18]));
  const ly: number[] = [], g: number[][] = [[], [], []];
  for (let s = -12; s <= 10; s += 0.25) {
    const v = 0.18 * 2 ** s, xyz = runXyz([v, v, v]);
    if (!(xyz[1] > 1e-9)) continue;
    const y = Math.log(xyz[1]);
    if (ly.length && y <= ly[ly.length - 1] + 1e-9) continue;
    const lg = logGain(xyz);
    ly.push(y);
    for (let i = 0; i < 3; i++) g[i].push(grey[i] + (1 - keep) * (lg[i] - grey[i]));
  }
  // resample the gains on a uniform log-Y grid and fold them into one 3x3 per bin
  const G = 256, y0 = ly.length ? ly[0] : 0, y1 = ly.length ? ly[ly.length - 1] : 1, dy = (y1 - y0) / (G - 1) || 1;
  const mats = new Float64Array(G * 9);
  for (let i = 0; i < G; i++) {
    const y = y0 + i * dy;
    const d = [0, 1, 2].map(c => Math.exp(ly.length ? interp(ly, g[c], y) : grey[c]));
    const m = mm(Binv, BRADFORD.map((row, r) => row.map(v => v * d[r])));
    for (let k = 0; k < 9; k++) mats[i * 9 + k] = m[(k / 3) | 0][k % 3];
  }
  return xyz => {
    const pos = (Math.log(Math.max(xyz[1], 1e-12)) - y0) / dy;
    const i = Math.min(G - 2, Math.max(0, Math.floor(pos))), f = Math.min(1, Math.max(0, pos - i));
    const o = i * 9, out: Vec3 = [0, 0, 0];
    for (let r = 0; r < 3; r++) {
      let acc = 0;
      for (let c = 0; c < 3; c++) { const k = o + r * 3 + c; acc += (mats[k] + f * (mats[k + 9] - mats[k])) * xyz[c]; }
      out[r] = acc;
    }
    return out;
  };
}

/** Everything that depends only on the stock + options, computed once. */
interface Chain {
  run: (rgbLinear: Vec3) => Vec3;
}
const chains = new Map<string, Chain>();

const INVERSION_GAMMA = 3.0;
const TRAIN_GAMMA = 3.0;

// ColorChecker 2005 xyY (upstream color_processing.COLORCHECKER_2005, minus the white reference)
const COLORCHECKER: [number, number][] = [
  [0.4316, 0.3777], [0.4197, 0.3744], [0.276, 0.3016], [0.3703, 0.4499], [0.2999, 0.2856], [0.2848, 0.3911],
  [0.5295, 0.4055], [0.2305, 0.2106], [0.5012, 0.3273], [0.3319, 0.2482], [0.3984, 0.5008], [0.4957, 0.4427],
  [0.2018, 0.1692], [0.3253, 0.5032], [0.5686, 0.3303], [0.4697, 0.4734], [0.4159, 0.2688], [0.2131, 0.3023],
  [0.3469, 0.3608], [0.344, 0.3584], [0.3432, 0.3581], [0.3446, 0.3579], [0.3401, 0.3548], [0.3406, 0.3537],
];

/**
 * Chromaticities the scan inversion is fitted on. Upstream uses the RawToACES
 * reflectance set (not shipped here); we use the ColorChecker plus a ring of
 * moderately saturated Rec.709 colours so skies and foliage keep their hue.
 */
const TRAINING_XY: [number, number][] = (() => {
  const out = COLORCHECKER.slice();
  for (let h = 0; h < 12; h++) for (const sat of [0.35, 0.7]) {
    const a = (h / 12) * 2 * Math.PI;
    // hue ring in linear Rec.709: grey + sat * (cos/sin direction), kept positive
    const rgb = [0, 1, 2].map(i => Math.max(0, 1 + sat * Math.cos(a - (i * 2 * Math.PI) / 3)));
    const X = mv(SRGB_TO_XYZ, rgb), S = X[0] + X[1] + X[2];
    out.push([X[0] / S, X[1] / S]);
  }
  return out;
})();

/** APD scan densities -> linear layer exposures (upstream apd_to_xyz before its matrix). */
function apdToExp(apd: number[], gamma: number): number[] {
  const cdd = [apd[0], apd[1] * 0.92, apd[2] * 0.95];
  const ref = 0.78 * gamma - log10(0.18);
  return [0, 1, 2].map(j => pow10(gamma * (cdd[0] * CDD_TO_CID[0][j] + cdd[1] * CDD_TO_CID[1][j] + cdd[2] * CDD_TO_CID[2][j]) - ref));
}
/** Degree-1 root-polynomial expansion: scales linearly with exposure. */
const rootPoly = (e: number[]) => [e[0], e[1], e[2], Math.sqrt(e[0] * e[1]), Math.sqrt(e[1] * e[2]), Math.sqrt(e[0] * e[2])];

function buildChain(stock: FilmStockId, opts: FilmOptions): Chain {
  const def = resolveChain(stock, opts);
  const neg = getProfile(def.negative);
  const ev = 2 ** (opts.exposure ?? 0);
  const baseLights = opts.printerLights ?? [0, 0, 0];
  let lights = baseLights, untrimmed = baseLights;
  // Printer points (overall density + per-lamp trims) on top of any printer-light offsets.
  // The grey balance below is measured with the trims left out, so a trim stays a cast.
  const trims = opts.printTrims && opts.printTrims.some(v => v) ? opts.printTrims : null;
  if (opts.printDensity || trims) {
    const d = opts.printDensity ?? 0, t = trims ?? [0, 0, 0];
    lights = [0, 1, 2].map(k => baseLights[k] + (d + t[k]) * POINT_STOPS) as Vec3;
    untrimmed = [0, 1, 2].map(k => baseLights[k] + d * POINT_STOPS) as Vec3;
  }
  const corr = exposureCorrection(neg);
  const D = new Float64Array(neg.c), tmp = new Float64Array(neg.c);
  const toXyz = (rgb: Vec3) => mv(SRGB_TO_XYZ, rgb.map(v => Math.max(0, v))) as Vec3;

  // Print Lab negative processing (never for slides, which are viewed directly).
  // Pushed film is rated faster, so the camera gives it less light; the lab times
  // the print on the processed grey card, so mid grey still prints at aim.
  const push = def.reversal ? 0 : Math.round(Math.min(2, Math.max(-1, opts.push ?? 0)));
  const fN = def.reversal ? 0 : Math.min(1, Math.max(0, opts.flashNeg ?? 0)) * FLASH_NEG_MAX;
  const rate = push ? 2 ** -push : 1;
  const flashN = fN ? neg.Href.map(h => h * fN) : null;
  let negP = neg;
  if (push || fN) {
    negP = developed(neg, push);
    const dRef = Array.from(exposeNegative(negP, GREY_XYZ, rate, new Float64Array(neg.c), new Float64Array(neg.c), corr, flashN));
    const sd = negP.sd, dMinSd = negP.dMinSd;
    const dRefSd = negP.bw ? WL.map(() => dRef[0] + dMinSd[0])
      : WL.map((_, w) => sd[w][0] * dRef[0] + sd[w][1] * dRef[1] + sd[w][2] * dRef[2] + dMinSd[w]);
    negP = { ...negP, dRef, dRefSd };
  }
  const evN = ev * rate;
  const fP = def.print ? Math.min(1, Math.max(0, opts.flashPrint ?? 0)) * FLASH_PRINT_MAX : 0;

  // ---- B&W negative -> B&W print ----
  if (neg.bw) {
    const prt = getProfile(def.print!);
    const lgt = untrimmed[1]; // one lamp for B&W: overall density only
    const lg = lgt * log10(2);
    // Print flash: exposure the print gets anyway, so the timing supplies the rest of the grey card
    const off = fP ? log10(prt.Href[0] * (2 ** lgt - fP)) + negP.dRef[0] : prt.logHref[0] + negP.dRef[0] + lg;
    const flashE = prt.Href[0] * fP;
    return {
      run: rgb => {
        exposeNegative(negP, toXyz(rgb), evN, D, tmp, corr, flashN);
        const dp = fP ? curveAt(prt, 0, log10(pow10(-D[0] + off) + flashE)) : curveAt(prt, 0, -D[0] + off);
        const t = encodeSrgb(Math.min(1, pow10(-dp)));
        return [t, t, t];
      },
    };
  }

  const projWhite = cctToXyz(6500);
  const keep = opts.crossover ?? DEFAULT_CROSSOVER;
  const sat = opts.saturation ?? def.saturation;

  // ---- slide / instant film viewed directly (upstream: no print, no inversion) ----
  if (def.reversal) {
    const light = spectrumOf(cctToXyz(neg.raw.projectionKelvin ?? 6500));
    const om = WL.map((_, w) => CMF[w].map(v => v * light[w] * pow10(-neg.dMinSd[w])));
    const nsd = flat3(neg.sd, -LN10), omf = flat3(om, 1);
    const project = (d0: number, d1: number, d2: number): Vec3 => {
      let x = 0, y = 0, z = 0;
      for (let w = 0, o = 0; w < N; w++, o += 3) {
        const t = Math.exp(Math.min(0, nsd[o] * d0 + nsd[o + 1] * d1 + nsd[o + 2] * d2));
        x += t * omf[o]; y += t * omf[o + 1]; z += t * omf[o + 2];
      }
      return [x, y, z];
    };
    // Clear film (the lightest the slide gets) is display white.
    const white = project(0, 0, 0)[1] || 1;
    const k = 1 / white;
    const runRaw = (rgb: Vec3): Vec3 => {
      exposeNegative(neg, toXyz(rgb), ev, D, tmp, corr);
      const v = project(D[0], D[1], D[2]);
      return [v[0] * k, v[1] * k, v[2] * k];
    };
    const balance = neutralAxis(runRaw, keep);
    return { run: rgb => toDisplay(balance(runRaw(rgb)), sat, false) };
  }

  // ---- colour negative -> print -> projection ----
  if (def.print) {
    const prt = getProfile(def.print);
    const flashP = fP ? prt.Href.map(h => h * fP) : null;
    const light = spectrumOf(projWhite);
    const om = WL.map((_, w) => CMF[w].map(v => v * light[w] * pow10(-prt.dMinSd[w])));
    const Dp = new Float64Array(3);
    // flat copies for the hot loop (natural-log units folded in)
    const nsd = flat3(neg.sd, -LN10), psd = flat3(prt.sd, -LN10), omf = flat3(om, 1);
    const printMatrix = (l: Vec3) => {
      const lamp = printerLight(negP, prt, l, flashP);
      return flat3(WL.map((_, w) => prt.sens[w].map(s => s * lamp[w] * pow10(-neg.dMinSd[w]))), 1);
    };
    let pmf = printMatrix(trims ? untrimmed : lights);
    const f0 = flashP ? flashP[0] : 0, f1 = flashP ? flashP[1] : 0, f2 = flashP ? flashP[2] : 0;
    // Bleach bypass: retained silver, a neutral density in proportion to the dye formed
    const bb = Math.min(1, Math.max(0, opts.bleach ?? 0));
    let silver = 0, gain = 1;
    const runWith = (rgb: Vec3): Vec3 => {
      exposeNegative(negP, toXyz(rgb), evN, D, tmp, corr, flashN);
      const d0 = D[0], d1 = D[1], d2 = D[2];
      let e0 = 0, e1 = 0, e2 = 0;
      for (let w = 0, o = 0; w < N; w++, o += 3) {
        const t = Math.exp(nsd[o] * d0 + nsd[o + 1] * d1 + nsd[o + 2] * d2);
        e0 += t * pmf[o]; e1 += t * pmf[o + 1]; e2 += t * pmf[o + 2];
      }
      if (gain !== 1) { e0 *= gain; e1 *= gain; e2 *= gain; }
      Dp[0] = curveAt(prt, 0, log10(Math.max(e0 + f0, 1e-5)));
      Dp[1] = curveAt(prt, 1, log10(Math.max(e1 + f1, 1e-5)));
      Dp[2] = curveAt(prt, 2, log10(Math.max(e2 + f2, 1e-5)));
      const ag = silver ? -LN10 * silver * (Dp[0] + Dp[1] + Dp[2]) / 3 : 0;
      let x = 0, y = 0, z = 0;
      for (let w = 0, o = 0; w < N; w++, o += 3) {
        const t = Math.exp(Math.min(0, psd[o] * Dp[0] + psd[o + 1] * Dp[1] + psd[o + 2] * Dp[2] + ag));
        x += t * omf[o]; y += t * omf[o + 1]; z += t * omf[o + 2];
      }
      return [x, y, z];
    };
    if (bb) {
      // Re-time the print so mid grey still projects at the same brightness with the silver in
      const grey: Vec3 = [0.18 / ev, 0.18 / ev, 0.18 / ev];
      const aim = runWith(grey)[1];
      silver = bb * SILVER_PER_DYE;
      let lo = -2, hi = 0.5; // log10 print exposure gain
      for (let it = 0; it < 40; it++) {
        const mid = (lo + hi) / 2;
        gain = pow10(mid);
        if (runWith(grey)[1] > aim) lo = mid; else hi = mid;
      }
      gain = pow10((lo + hi) / 2);
    }
    const balance = neutralAxis(runWith, keep);
    if (trims) pmf = printMatrix(lights);
    return { run: rgb => toDisplay(balance(runWith(rgb)), sat, false) };
  }

  // ---- colour negative -> APD scan -> inversion ----
  const apm = WL.map((_, w) => APD[w].map(v => v * pow10(-neg.dMinSd[w])));
  const nsd = flat3(neg.sd, -LN10), apf = flat3(apm, 1);
  const scanRaw = (Dn: ArrayLike<number>) => {
    let s0 = 0, s1 = 0, s2 = 0;
    for (let w = 0, o = 0; w < N; w++, o += 3) {
      const t = Math.exp(nsd[o] * Dn[0] + nsd[o + 1] * Dn[1] + nsd[o + 2] * Dn[2]);
      s0 += t * apf[o]; s1 += t * apf[o + 1]; s2 += t * apf[o + 2];
    }
    return [-log10(Math.max(s0, 1e-5)), -log10(Math.max(s1, 1e-5)), -log10(Math.max(s2, 1e-5))];
  };
  const refApd = scanRaw(negP.dRef);
  let comp = (trims ? untrimmed : lights).map(l => 0.3 * l);
  const scan = (Dn: ArrayLike<number>) => scanRaw(Dn).map((v, k) => v + LAD_NEGATIVE[k] - refApd[k] - comp[k]);

  // Fit the per-stock inversion (upstream _solve_cid_to_xyz). Deviation: upstream
  // fits a 3x3 matrix; a 3x3 can't keep blue skies from turning lavender here, so we
  // fit a root-polynomial (exposure-invariant, Finlayson 2015) 6x3 on the
  // ColorChecker + a ring of Rec.709 hues, each sample weighted equally.
  const train = TRAINING_XY.map(([x, y]) => { const S = 0.18; return [x * S, y * S, (1 - x - y) * S] as Vec3; });
  const feats = train.map(t => rootPoly(apdToExp(scan(exposeNegative(negP, t, rate, new Float64Array(3), new Float64Array(3), corr, flashN)), TRAIN_GAMMA)));
  const wts = feats.map(f => 1 / Math.max(1e-9, f[0] + f[1] + f[2]));
  const Fw = feats.map((f, i) => f.map(v => v * wts[i])), Tw = train.map((t, i) => t.map(v => v * wts[i]));
  const FtF = tdot(Fw, Fw), FtT = tdot(Fw, Tw);
  for (let i = 0; i < 6; i++) FtF[i][i] += 1e-6 * FtF[i][i]; // light ridge for stability
  const cols = [0, 1, 2].map(k => solve(FtF, FtT.map(r => r[k])));
  // Normalise so equal exposures map to the projector white (as upstream's column normalisation)
  const Mfit = Array.from({ length: 6 }, (_, j) => [0, 1, 2].map(k => (cols[k][j] / cols[k].reduce((a, b) => a + b, 0)) * projWhite[k]));
  const invert = (apd: number[]): Vec3 => {
    const f = rootPoly(apdToExp(apd, INVERSION_GAMMA));
    return [0, 1, 2].map(k => f.reduce((a, v, j) => a + v * Mfit[j][k], 0)) as Vec3;
  };

  const runXyz = (rgb: Vec3) => invert(scan(exposeNegative(negP, toXyz(rgb), evN, D, tmp, corr, flashN)));
  // Scanner grey balance (deviation from upstream, which leaves a small residual
  // cast here): whatever a grey card scans to is adapted onto D65, like a lab
  // operator clicking the grey card. Brightness is untouched.
  const balance = neutralAxis(runXyz, keep);
  if (trims) comp = lights.map(l => 0.3 * l);
  return { run: rgb => toDisplay(balance(runXyz(rgb)), sat, true) };
}

/** Print Lab fields in a stable order (only when any is set, so existing cache keys don't change). */
const PL_KEYS = ["negative", "print", "push", "bleach", "flashNeg", "flashPrint", "printDensity", "printTrims"] as const;
const plKey = (o: FilmOptions) => (PL_KEYS.some(k => o[k] !== undefined) ? `|pl:${JSON.stringify(PL_KEYS.map(k => o[k] ?? null))}` : "");

const optsKey = (stock: FilmStockId, opts: FilmOptions = {}) =>
  `${stock}|${opts.exposure ?? 0}|${(opts.printerLights ?? [0, 0, 0]).join(",")}|${opts.crossover ?? DEFAULT_CROSSOVER}|${opts.saturation ?? ""}${plKey(opts)}`;

function chainFor(stock: FilmStockId, opts: FilmOptions = {}): Chain {
  const key = optsKey(stock, opts);
  let ch = chains.get(key);
  if (!ch) {
    ch = buildChain(stock, opts); chains.set(key, ch);
    // Print Lab makes a new chain per setting; keep the most recent ones only
    if (chains.size > CACHE_MAX) chains.delete(chains.keys().next().value!);
  }
  return ch;
}

/**
 * Run one scene-linear Rec.709/sRGB colour through the stock's full chain.
 * Returns display sRGB (encoded, 0..1).
 */
export function simulateFilm(rgbLinear: Vec3, stock: FilmStockId, opts?: FilmOptions): Vec3 {
  return chainFor(stock, opts).run(rgbLinear);
}

// ---------------------------------------------------------------------------
// Baked LUT in a log2 shaper domain (scene-linear input)
// ---------------------------------------------------------------------------
/** Shaper: u = (log2(x / 0.18) - LO) / (HI - LO), covering -8..+6 stops around grey. */
export const FILM_LUT_STOPS = { lo: -8, hi: 6 } as const;
const MID = 0.18;
export const filmShaper = (x: number) => {
  const s = Math.log2(Math.max(x, 1e-9) / MID);
  return Math.min(1, Math.max(0, (s - FILM_LUT_STOPS.lo) / (FILM_LUT_STOPS.hi - FILM_LUT_STOPS.lo)));
};
export const filmUnshaper = (u: number) => MID * 2 ** (FILM_LUT_STOPS.lo + u * (FILM_LUT_STOPS.hi - FILM_LUT_STOPS.lo));

export interface FilmLut { size: number; data: Float32Array }
const luts = new Map<string, FilmLut>();
/** Most film tables (and chains) kept at once: ~0.4 MB each at 33³. */
const CACHE_MAX = 24;
const lutKey = (stock: FilmStockId, size: number, opts?: FilmOptions) => `${optsKey(stock, opts)}|${size}`;
function keep(key: string, lut: FilmLut) {
  luts.delete(key); luts.set(key, lut); // newest last
  if (luts.size > CACHE_MAX) luts.delete(luts.keys().next().value!);
}

/** The stock's chain as a size^3 LUT over the log shaper domain (red fastest), not cached. */
export function computeFilmLut(stock: FilmStockId, size = 33, opts?: FilmOptions): FilmLut {
  const chain = chainFor(stock, opts);
  const axis = Array.from({ length: size }, (_, i) => filmUnshaper(i / (size - 1)));
  const data = new Float32Array(size ** 3 * 3);
  let i = 0;
  for (let b = 0; b < size; b++) for (let g = 0; g < size; g++) for (let r = 0; r < size; r++) {
    const v = chain.run([axis[r], axis[g], axis[b]]);
    data[i++] = v[0]; data[i++] = v[1]; data[i++] = v[2];
  }
  return { size, data };
}

/** Bake (once, cached) the stock's chain into a size^3 LUT over the log shaper domain (red fastest). */
export function bakeFilmLut(stock: FilmStockId, size = 33, opts?: FilmOptions): FilmLut {
  const key = lutKey(stock, size, opts);
  const hit = luts.get(key);
  if (hit) { keep(key, hit); return hit; }
  const lut = computeFilmLut(stock, size, opts);
  keep(key, lut);
  return lut;
}

/** Store a film LUT baked elsewhere (the colour worker) so later bakes here reuse it. */
export function primeFilmLut(stock: FilmStockId, size: number, opts: FilmOptions | undefined, data: Float32Array) {
  keep(lutKey(stock, size, opts), { size, data });
}

/** The stock's baked LUT if it's already cached (never bakes). */
export function peekFilmLut(stock: FilmStockId, size = 33, opts?: FilmOptions): FilmLut | null {
  return luts.get(lutKey(stock, size, opts)) ?? null;
}

/** Trilinear sample of a baked film LUT with scene-linear input. Returns display sRGB. */
export function sampleFilmLut(lut: FilmLut, rgbLinear: Vec3): Vec3 {
  const n = lut.size, m = n - 1, d = lut.data;
  const f0 = filmShaper(rgbLinear[0]) * m, f1 = filmShaper(rgbLinear[1]) * m, f2 = filmShaper(rgbLinear[2]) * m;
  const r = Math.min(m - 1, Math.floor(f0)), g = Math.min(m - 1, Math.floor(f1)), b = Math.min(m - 1, Math.floor(f2));
  const tr0 = f0 - r, tg = f1 - g, tb = f2 - b;
  const out: Vec3 = [0, 0, 0];
  const i000 = ((b * n + g) * n + r) * 3, sg = n * 3, sb = n * n * 3;
  for (let ch = 0; ch < 3; ch++) {
    const c000 = d[i000 + ch], c100 = d[i000 + 3 + ch], c010 = d[i000 + sg + ch], c110 = d[i000 + sg + 3 + ch];
    const c001 = d[i000 + sb + ch], c101 = d[i000 + sb + 3 + ch], c011 = d[i000 + sb + sg + ch], c111 = d[i000 + sb + sg + 3 + ch];
    const c00 = c000 + (c100 - c000) * tr0, c10 = c010 + (c110 - c010) * tr0;
    const c01 = c001 + (c101 - c001) * tr0, c11 = c011 + (c111 - c011) * tr0;
    const c0 = c00 + (c10 - c00) * tg, c1 = c01 + (c11 - c01) * tg;
    out[ch] = c0 + (c1 - c0) * tb;
  }
  return out;
}

/** Diagnostics for tests: processed profile facts. */
export function filmInfo(id: string) {
  const p = getProfile(id);
  return { logHref: p.logHref, dRef: p.dRef, masking: p.masking, range: [p.x0, p.x0 + p.dx * (GRID - 1)] };
}
