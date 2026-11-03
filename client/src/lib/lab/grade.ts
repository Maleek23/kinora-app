/**
 * The colourist's grade: Grade → Film → Texture.
 *
 * Two places in the colour pipeline, both baked into the same 3D LUT as the
 * film (so the preview, photo/video export, every LUT export — including the
 * camera-log LUTs for Resolve — and .kinora files all carry it):
 *
 *  PRE-FILM (scene-referred): balance the shot before the stock sees it, the way
 *  a colourist works on log in front of a film emulation.
 *    - Wheels: ASC CDL (slope / offset / power per channel + saturation),
 *      driven by Lift / Gamma / Gain wheels.
 *    - Tone: log contrast around a pivot, whites, blacks.
 *    - HSL: six hue vectors (red, yellow, green, cyan, blue, magenta) × hue / sat / lum.
 *  All of this runs on DaVinci Intermediate log codes (an open, published log
 *  curve), so a CDL means the same thing here as in a log grade elsewhere.
 *
 *  POST-FILM (display-referred, after the print): finishing touches that read
 *  best on the final picture.
 *    - Vibrance, fade (lift blacks toward grey, white stays), split tone.
 *    - Curves: RGB master + per channel, Hue vs Sat, Hue vs Hue.
 *
 * An absent grade, or one at its defaults, is skipped entirely, so edits made
 * before the grade existed render exactly as they did.
 */
import type { Vec3 } from "./pipeline";

export type Pt = [number, number];
export interface Wheel { x: number; y: number; m: number }
export const HSL_VECTORS = ["red", "yellow", "green", "cyan", "blue", "magenta"] as const;
export type HslVector = typeof HSL_VECTORS[number];
export interface HslAdjust { h: number; s: number; l: number }
export interface Curves { master?: Pt[]; r?: Pt[]; g?: Pt[]; b?: Pt[]; hueSat?: Pt[]; hueHue?: Pt[] }

export interface Grade {
  /** Wheels (UI) — the CDL below is derived from them. */
  lift?: Wheel; gamma?: Wheel; gain?: Wheel;
  /** ASC CDL saturation (pre-film). 1 = unchanged. */
  cdlSat?: number;
  /** Log contrast (pre-film): -1..1 around the pivot (log code, default mid grey). */
  contrast?: number; pivot?: number;
  whites?: number; blacks?: number;        // -1..1, pre-film
  hsl?: Partial<Record<HslVector, HslAdjust>>;
  skinSafe?: boolean;                      // keep skin hues out of the HSL moves
  vibrance?: number;                       // -1..1, post-film
  fade?: number;                           // 0..1, post-film
  splitShadowHue?: number; splitShadow?: number;       // hue 0..360, amount 0..1
  splitHighlightHue?: number; splitHighlight?: number;
  splitBalance?: number;                   // -1..1
  curves?: Curves;
}

/** DaVinci Intermediate mid grey (0.18 linear). */
export const LOG_MID = 0.336043;
const DI = { A: 0.0075, B: 7.0, C: 0.07329248, M: 10.44426855, LIN_CUT: 0.00262409, LOG_CUT: 0.02740668 };
const enc = (l: number) => (l <= DI.LIN_CUT ? l * DI.M : (Math.log2(l + DI.A) + DI.B) * DI.C);
const dec = (t: number) => (t <= DI.LOG_CUT ? t / DI.M : Math.pow(2, t / DI.C - DI.B) - DI.A);

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const clamp01 = (v: number) => clamp(v, 0, 1);
const smooth = (e0: number, e1: number, x: number) => { const t = clamp01((x - e0) / (e1 - e0)); return t * t * (3 - 2 * t); };
const luma = (c: Vec3) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
const deg = Math.PI / 180;

const wheelZero = (w?: Wheel) => !w || (Math.abs(w.x) < 1e-4 && Math.abs(w.y) < 1e-4 && Math.abs(w.m) < 1e-4);
const curveIdentity = (pts?: Pt[], hue = false) => !pts || pts.length === 0 || (hue ? pts.every(p => Math.abs(p[1] - 0.5) < 1e-4) : pts.every(p => Math.abs(p[0] - p[1]) < 1e-4));

export function preIsIdentity(g?: Grade): boolean {
  if (!g) return true;
  return wheelZero(g.lift) && wheelZero(g.gamma) && wheelZero(g.gain) && Math.abs((g.cdlSat ?? 1) - 1) < 1e-4
    && !g.contrast && !g.whites && !g.blacks
    && !HSL_VECTORS.some(k => { const a = g.hsl?.[k]; return a && (a.h || Math.abs(a.s - 1) > 1e-4 || Math.abs(a.l - 1) > 1e-4); });
}
export function postIsIdentity(g?: Grade): boolean {
  if (!g) return true;
  const c = g.curves;
  return !g.vibrance && !g.fade && !g.splitShadow && !g.splitHighlight
    && curveIdentity(c?.master) && curveIdentity(c?.r) && curveIdentity(c?.g) && curveIdentity(c?.b)
    && curveIdentity(c?.hueSat, true) && curveIdentity(c?.hueHue, true);
}
export const gradeIsIdentity = (g?: Grade) => preIsIdentity(g) && postIsIdentity(g);

// ---------- wheels -> CDL ----------

/**
 * Wheel puck → zero-luminance RGB push. The pad angle is the hue: red at the
 * top, then clockwise yellow, green, cyan, blue, magenta (see WHEEL_RING_CSS).
 */
export function wheelRgb(w?: Wheel): Vec3 {
  if (!w) return [0, 0, 0];
  const r = Math.min(1, Math.hypot(w.x, w.y));
  if (r < 1e-6) return [0, 0, 0];
  const th = Math.atan2(w.x, w.y);
  const v: Vec3 = [Math.cos(th), Math.cos(th - (2 * Math.PI) / 3), Math.cos(th + (2 * Math.PI) / 3)];
  const y = luma(v);
  return v.map(c => (c - y) * r) as Vec3;
}
export const WHEEL_RING_CSS = "conic-gradient(from 0deg, #e04848, #d8c040, #40c050, #40c0c8, #4060e0, #c048c0, #e04848)";

export interface Cdl { slope: Vec3; offset: Vec3; power: Vec3; sat: number }
/** The ASC CDL the wheels describe: Lift → offset, Gamma → power, Gain → slope. */
export function wheelsToCdl(g: Grade): Cdl {
  const lift = wheelRgb(g.lift), gam = wheelRgb(g.gamma), gain = wheelRgb(g.gain);
  const offset = lift.map(c => (g.lift?.m ?? 0) * 0.14 + c * 0.07) as Vec3;
  const power = gam.map(c => Math.pow(2, -((g.gamma?.m ?? 0) * 0.5 + c * 0.35))) as Vec3;
  const slope = gain.map(c => Math.pow(2, (g.gain?.m ?? 0) * 0.6 + c * 0.35)) as Vec3;
  return { slope, offset, power, sat: g.cdlSat ?? 1 };
}

function applyCdl(c: Vec3, cdl: Cdl): Vec3 {
  // ASC CDL around the log code: out = (in × slope + offset) ^ power, then saturation (Rec.709 weights)
  let o = c.map((v, i) => {
    const x = v * cdl.slope[i] + cdl.offset[i];
    return x <= 0 ? x : Math.pow(x, cdl.power[i]);
  }) as Vec3;
  if (Math.abs(cdl.sat - 1) > 1e-4) { const y = luma(o); o = o.map(v => y + (v - y) * cdl.sat) as Vec3; }
  return o;
}

// ---------- HSL (six vectors) ----------

const HUE_CENTRES: Record<HslVector, number> = { red: 0, yellow: 60, green: 120, cyan: 180, blue: 240, magenta: 300 };

/** Opponent split of an RGB triple: mean, red–(green+blue) axis and green–blue axis. Hue 0 red, 120 green, 240 blue. */
function opp(c: Vec3) {
  const m = (c[0] + c[1] + c[2]) / 3;
  const a = c[0] - (c[1] + c[2]) / 2, b = ((c[1] - c[2]) * Math.sqrt(3)) / 2;
  return { m, a, b, C: Math.hypot(a, b), h: ((Math.atan2(b, a) / deg) + 360) % 360 };
}
const fromOpp = (m: number, a: number, b: number): Vec3 => [m + (2 * a) / 3, m - a / 3 + b / Math.sqrt(3), m - a / 3 - b / Math.sqrt(3)];

function applyHsl(c: Vec3, g: Grade): Vec3 {
  const o = opp(c);
  if (o.C < 1e-6) return c;
  let dh = 0, s = 0, l = 0, wsum = 0;
  for (const k of HSL_VECTORS) {
    const adj = g.hsl?.[k];
    let d = Math.abs(((o.h - HUE_CENTRES[k] + 540) % 360) - 180);
    if (d >= 60) continue;
    const w = Math.cos((d / 60) * (Math.PI / 2)) ** 2; // raised cosine: neighbouring vectors sum to 1
    dh += w * (adj?.h ?? 0); s += w * (adj?.s ?? 1); l += w * (adj?.l ?? 1); wsum += w;
  }
  if (wsum > 0) { s /= wsum; l /= wsum; dh /= wsum; } else { s = 1; l = 1; }
  // Skin-safe: skin sits around orange (≈20–45° here); keep it out of the moves
  if (g.skinSafe) {
    const ds = ((o.h - 32 + 540) % 360) - 180;
    const keep = Math.exp(-((ds / 18) ** 2)) * smooth(0.01, 0.04, o.C);
    dh *= 1 - keep; s = 1 + (s - 1) * (1 - keep); l = 1 + (l - 1) * (1 - keep);
  }
  // Greys don't move: every change scales with how colourful the pixel is
  const cw = smooth(0.0, 0.06, o.C);
  const h = (o.h + dh * cw) * deg, C = o.C * (1 + (s - 1) * cw);
  const m = o.m + (l - 1) * 0.12 * cw;
  return fromOpp(m, C * Math.cos(h), C * Math.sin(h));
}

// ---------- pre-film ----------

/** Scene-linear Rec.709 in and out. Runs before the film stage. */
export function gradePre(lin: Vec3, g?: Grade): Vec3 {
  if (preIsIdentity(g)) return lin;
  const G = g!;
  let c = lin.map(enc) as Vec3;
  if (!(wheelZero(G.lift) && wheelZero(G.gamma) && wheelZero(G.gain) && Math.abs((G.cdlSat ?? 1) - 1) < 1e-4)) c = applyCdl(c, wheelsToCdl(G));
  if (G.contrast) {
    const p = clamp(G.pivot ?? LOG_MID, 0.05, 0.95), k = Math.exp(G.contrast * 0.7);
    c = c.map(v => p + (v - p) * k) as Vec3;
  }
  if (G.whites || G.blacks) {
    const y = luma(c);
    const shift = (G.whites ?? 0) * 0.12 * smooth(LOG_MID, 0.62, y) + (G.blacks ?? 0) * 0.12 * (1 - smooth(0.02, LOG_MID, y));
    c = c.map(v => v + shift) as Vec3;
  }
  if (G.hsl) c = applyHsl(c, G);
  return c.map(dec) as Vec3;
}

// ---------- post-film ----------

function hueTint(hueDeg: number): Vec3 {
  const t = hueDeg * deg;
  const v: Vec3 = [Math.cos(t), Math.cos(t - (2 * Math.PI) / 3), Math.cos(t + (2 * Math.PI) / 3)];
  const y = luma(v);
  return v.map(c => c - y) as Vec3;
}

// Curves: monotone cubic (Fritsch–Carlson) for tone, periodic Catmull-Rom for hue
function monotone(pts: Pt[]): (x: number) => number {
  const p = [...pts].sort((a, b) => a[0] - b[0]);
  if (p.length < 2) return x => x;
  const n = p.length, dx: number[] = [], m: number[] = [], t: number[] = [];
  for (let i = 0; i < n - 1; i++) { dx[i] = p[i + 1][0] - p[i][0] || 1e-6; m[i] = (p[i + 1][1] - p[i][1]) / dx[i]; }
  t[0] = m[0]; t[n - 1] = m[n - 2];
  for (let i = 1; i < n - 1; i++) t[i] = m[i - 1] * m[i] <= 0 ? 0 : (m[i - 1] + m[i]) / 2;
  for (let i = 0; i < n - 1; i++) {
    if (Math.abs(m[i]) < 1e-9) { t[i] = 0; t[i + 1] = 0; continue; }
    const a = t[i] / m[i], b = t[i + 1] / m[i], s = a * a + b * b;
    if (s > 9) { const k = 3 / Math.sqrt(s); t[i] = k * a * m[i]; t[i + 1] = k * b * m[i]; }
  }
  return (x: number) => {
    if (x <= p[0][0]) return p[0][1];
    if (x >= p[n - 1][0]) return p[n - 1][1];
    let i = 0; while (i < n - 2 && x > p[i + 1][0]) i++;
    const h = dx[i], u = (x - p[i][0]) / h, u2 = u * u, u3 = u2 * u;
    return (2 * u3 - 3 * u2 + 1) * p[i][1] + (u3 - 2 * u2 + u) * h * t[i] + (-2 * u3 + 3 * u2) * p[i + 1][1] + (u3 - u2) * h * t[i + 1];
  };
}
function periodic(pts: Pt[]): (x: number) => number {
  const p = [...pts].sort((a, b) => a[0] - b[0]);
  if (!p.length) return () => 0.5;
  if (p.length === 1) return () => p[0][1];
  const n = p.length;
  const at = (i: number): Pt => { const k = ((i % n) + n) % n, w = Math.floor(i / n); return [p[k][0] + w, p[k][1]]; };
  return (x: number) => {
    x = ((x % 1) + 1) % 1;
    // segment [i, i+1] containing x (with wrap)
    let i = -1; for (let k = 0; k < n; k++) if (p[k][0] <= x) i = k;
    const P1 = at(i), P2 = at(i + 1), P0 = at(i - 1), P3 = at(i + 2);
    const span = P2[0] - P1[0] || 1e-6, u = (x - P1[0]) / span;
    const m1 = ((P2[1] - P0[1]) / ((P2[0] - P0[0]) || 1)) * span, m2 = ((P3[1] - P1[1]) / ((P3[0] - P1[0]) || 1)) * span;
    const u2 = u * u, u3 = u2 * u;
    return (2 * u3 - 3 * u2 + 1) * P1[1] + (u3 - 2 * u2 + u) * m1 + (-2 * u3 + 3 * u2) * P2[1] + (u3 - u2) * m2;
  };
}
export const curveFunction = (pts: Pt[], hue: boolean) => (hue ? periodic(pts) : monotone(pts));

type Compiled = { master?: Float32Array; r?: Float32Array; g?: Float32Array; b?: Float32Array; hueSat?: Float32Array; hueHue?: Float32Array };
const compiled = new WeakMap<object, Compiled>();
function compile(c: Curves): Compiled {
  const hit = compiled.get(c); if (hit) return hit;
  const out: Compiled = {};
  for (const k of ["master", "r", "g", "b"] as const) {
    const pts = c[k]; if (curveIdentity(pts)) continue;
    const f = monotone(pts!), t = new Float32Array(1025);
    for (let i = 0; i <= 1024; i++) t[i] = clamp01(f(i / 1024));
    out[k] = t;
  }
  for (const k of ["hueSat", "hueHue"] as const) {
    const pts = c[k]; if (curveIdentity(pts, true)) continue;
    const f = periodic(pts!), t = new Float32Array(361);
    for (let i = 0; i <= 360; i++) t[i] = clamp01(f(i / 360));
    out[k] = t;
  }
  compiled.set(c, out); return out;
}
const look1 = (t: Float32Array, v: number) => { const n = t.length - 1, x = clamp01(v) * n, i = Math.min(n - 1, Math.floor(x)), f = x - i; return t[i] + (t[i + 1] - t[i]) * f; };

/** Display-referred sRGB in and out. Runs after the film (print) stage. */
export function gradePost(o: Vec3, g?: Grade): Vec3 {
  if (postIsIdentity(g)) return o;
  const G = g!;
  if (G.vibrance) {
    const mx = Math.max(...o), mn = Math.min(...o), s = mx > 1e-6 ? (mx - mn) / mx : 0;
    const k = 1 + G.vibrance * (1 - s) * (1 - s), y = luma(o);
    o = o.map(v => y + (v - y) * k) as Vec3;
  }
  if (G.splitShadow || G.splitHighlight) {
    const y = luma(o), cx = 0.5 + 0.3 * clamp(G.splitBalance ?? 0, -1, 1);
    const ws = 1 - smooth(0, cx, y), wh = smooth(cx, 1, y);
    const ts = hueTint(G.splitShadowHue ?? 220), th = hueTint(G.splitHighlightHue ?? 40);
    const as = (G.splitShadow ?? 0) * 0.09, ah = (G.splitHighlight ?? 0) * 0.09;
    o = o.map((v, i) => v + ws * as * ts[i] + wh * ah * th[i]) as Vec3;
  }
  if (G.fade) o = o.map(v => v + G.fade! * 0.22 * Math.pow(1 - clamp01(v), 2)) as Vec3;
  if (G.curves) {
    const C = compile(G.curves);
    if (C.master || C.r || C.g || C.b) {
      o = o.map((v, i) => {
        let x = C.master ? look1(C.master, v) : clamp01(v);
        const ch = [C.r, C.g, C.b][i];
        if (ch) x = look1(ch, x);
        return x;
      }) as Vec3;
    }
    if (C.hueSat || C.hueHue) {
      const q = opp(o);
      if (q.C > 1e-5) {
        const hx = q.h / 360;
        const sk = C.hueSat ? look1(C.hueSat, hx) * 2 : 1;
        const sh = C.hueHue ? (look1(C.hueHue, hx) - 0.5) * 120 : 0;
        const h = (q.h + sh) * deg, Cn = q.C * sk;
        o = fromOpp(q.m, Cn * Math.cos(h), Cn * Math.sin(h));
      }
    }
  }
  return o.map(clamp01) as Vec3;
}

/** Defensive copy/sanitise for files and storage (unknown keys dropped, numbers clamped). */
export function sanitizeGrade(raw: unknown): Grade | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const r = raw as Record<string, unknown>, g: Grade = {};
  const num = (k: string, a: number, b: number) => (typeof r[k] === "number" && isFinite(r[k] as number) ? clamp(r[k] as number, a, b) : undefined);
  const wheel = (k: string): Wheel | undefined => {
    const w = r[k] as Record<string, unknown> | undefined;
    if (!w || typeof w !== "object") return undefined;
    const n = (v: unknown, a: number, b: number) => (typeof v === "number" && isFinite(v) ? clamp(v, a, b) : 0);
    return { x: n(w.x, -1, 1), y: n(w.y, -1, 1), m: n(w.m, -1, 1) };
  };
  const pts = (v: unknown): Pt[] | undefined => Array.isArray(v) ? v.filter(p => Array.isArray(p) && p.length === 2 && p.every(n => typeof n === "number" && isFinite(n))).slice(0, 32).map(p => [clamp01(p[0]), clamp01(p[1])] as Pt) : undefined;
  g.lift = wheel("lift"); g.gamma = wheel("gamma"); g.gain = wheel("gain");
  g.cdlSat = num("cdlSat", 0, 2); g.contrast = num("contrast", -1, 1); g.pivot = num("pivot", 0.05, 0.95);
  g.whites = num("whites", -1, 1); g.blacks = num("blacks", -1, 1);
  g.vibrance = num("vibrance", -1, 1); g.fade = num("fade", 0, 1);
  g.splitShadowHue = num("splitShadowHue", 0, 360); g.splitShadow = num("splitShadow", 0, 1);
  g.splitHighlightHue = num("splitHighlightHue", 0, 360); g.splitHighlight = num("splitHighlight", 0, 1);
  g.splitBalance = num("splitBalance", -1, 1);
  if (typeof r.skinSafe === "boolean") g.skinSafe = r.skinSafe;
  if (r.hsl && typeof r.hsl === "object") {
    g.hsl = {};
    for (const k of HSL_VECTORS) {
      const a = (r.hsl as Record<string, Record<string, unknown>>)[k];
      if (!a || typeof a !== "object") continue;
      const n = (v: unknown, lo: number, hi: number, d: number) => (typeof v === "number" && isFinite(v) ? clamp(v, lo, hi) : d);
      g.hsl[k] = { h: n(a.h, -60, 60, 0), s: n(a.s, 0, 2, 1), l: n(a.l, 0, 2, 1) };
    }
  }
  if (r.curves && typeof r.curves === "object") {
    const c = r.curves as Record<string, unknown>; g.curves = {};
    for (const k of ["master", "r", "g", "b", "hueSat", "hueHue"] as const) { const p = pts(c[k]); if (p) g.curves[k] = p; }
  }
  for (const k of Object.keys(g) as (keyof Grade)[]) if (g[k] === undefined) delete g[k];
  return Object.keys(g).length ? g : undefined;
}
