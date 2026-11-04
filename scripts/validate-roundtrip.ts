/**
 * Round-trip check: did an editing app (Resolve, CapCut, the iPhone) apply a
 * Kinora LUT exactly the way Kinora does?
 *
 * Give it a still exported from the app after applying one of the kit's LUTs to
 * one of the kit's test charts. It finds the chart in the picture, lines it up,
 * measures all 81 patches and compares each with what Kinora's own LUT gives
 * (CIEDE2000, ΔE00). Verdict: PASS when the mean is ≤ 1 and the worst patch ≤ 3.
 * Otherwise it says what looks off: gamma, video levels, a colour cast,
 * saturation, a hue shift, clipping, banding, or the LUT not being applied.
 *
 *   npx tsx scripts/validate-roundtrip.ts <exported still or video> [--kit <unzipped kit folder>]
 *        [--look k1|teal-orange|pastel] [--chart rec709|davinci-intermediate|applelog|dwg-managed] [--all]
 *   npx tsx scripts/validate-roundtrip.ts --selftest
 *
 * Without --look/--chart it reads them from the file name (e.g.
 * "resolve__k1__rec709.tif"), or else tries every combination and uses the
 * closest. The dwg-managed chart is the Resolve Color Managed test: its LUT
 * outputs DaVinci WG/Intermediate, so the expected picture is that LUT followed
 * by Resolve's own output transform (Rec.709 Gamma 2.4, Output DRT None), and a
 * failure is checked against the usual set-up mistakes (tone mapping left on,
 * a Rec.709 LUT used inside colour management, the clip's input colour space).
 * Video files (.mp4/.mov from CapCut) are measured on their middle frame.
 * With --kit it uses the kit's own .cube files; otherwise it bakes them from the
 * current engine.
 */
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import sharp from "sharp";
import { deltaE2000, rgbToLab, type Lab } from "../packages/color-core/src/index";
import {
  CHART_H, CHART_W, KIT_CHARTS, KIT_LOOKS, applyCube, bakeKitCube, chartFileBase, chartLayout, cubeFileName, encodeColour,
  encodeImage, ffmpegPath, gradientAt, parseCube, readImage, renderChart, writeImage, display, resolveInputFrom709, resolveOutput,
  resolveOutputToneMapped, simpleTwin,
  type Gradient, type Img, type KitChart, type KitLook, type Patch, type RGB,
} from "./validation/kit";
import type { Lut3D } from "../packages/color-core/src/index";

const execp = promisify(execFile);
const PASS_MEAN = 1, PASS_MAX = 3;

// ------------------------------------------------------------------ finding the chart

interface Mapping { ax: number; bx: number; ay: number; by: number; confidence: number; notes: string[] }

const luma = (img: Img, x: number, y: number) => {
  const xi = Math.min(img.w - 1, Math.max(0, Math.round(x))), yi = Math.min(img.h - 1, Math.max(0, Math.round(y)));
  const i = (yi * img.w + xi) * 3; return 0.2126 * img.d[i] + 0.7152 * img.d[i + 1] + 0.0722 * img.d[i + 2];
};

/** Find the chart's rectangle (bars around it are black), then refine on the patch edges. */
export function findChart(img: Img): Mapping {
  const notes: string[] = [];
  // Bars around the chart (letterbox/pillarbox) are near black, or video-levels black (16/255)
  const ring: number[] = [];
  for (let x = 0; x < img.w; x += 3) ring.push(luma(img, x, 0), luma(img, x, img.h - 1));
  for (let y = 0; y < img.h; y += 3) ring.push(luma(img, 0, y), luma(img, img.w - 1, y));
  const bar = median(ring), thr = bar < 0.2 ? bar + 0.035 : -1;
  const occ = (n: number, m: number, at: (a: number, b: number) => number) => {
    const out: number[] = [];
    for (let a = 0; a < n; a++) { let k = 0; for (let b = 0; b < m; b += 2) if (at(a, b) > thr) k++; out.push(k / Math.ceil(m / 2)); }
    return out;
  };
  const rows = occ(img.h, img.w, (y, x) => luma(img, x, y));
  let top = rows.findIndex(v => v > 0.5), bottom = img.h - 1 - [...rows].reverse().findIndex(v => v > 0.5);
  if (top < 0) { top = 0; bottom = img.h - 1; }
  const cols = occ(img.w, bottom - top + 1, (x, y) => luma(img, x, y + top));
  let left = cols.findIndex(v => v > 0.5), right = img.w - 1 - [...cols].reverse().findIndex(v => v > 0.5);
  if (left < 0) { left = 0; right = img.w - 1; }
  const bw = right - left + 1, bh = bottom - top + 1;
  if (left === 0 && top === 0 && right === img.w - 1 && bottom === img.h - 1 && Math.abs(img.w / img.h - CHART_W / CHART_H) > 0.02)
    notes.push(`The picture is ${img.w}x${img.h}, not 16:9, and fills the frame: the chart may have been cropped or stretched. Set the project/canvas to 16:9 (1920x1080) and "fit", not "fill".`);

  // Edge points of every patch and gradient: vertical edges fix x, horizontal edges fix y
  const { patches, gradients } = chartLayout();
  const boxes = [...patches, ...gradients];
  const vx: { x: number; y: number }[] = [], hy: { x: number; y: number }[] = [];
  for (const b of boxes) for (let k = 1; k < 10; k++) {
    vx.push({ x: b.x - 0.5, y: b.y + (b.h * k) / 10 }, { x: b.x + b.w - 0.5, y: b.y + (b.h * k) / 10 });
    hy.push({ x: b.x + (b.w * k) / 10, y: b.y - 0.5 }, { x: b.x + (b.w * k) / 10, y: b.y + b.h - 0.5 });
  }
  const search = (pts: { x: number; y: number }[], axis: "x" | "y", a0: number, b0: number, other: [number, number]) => {
    let best = { a: a0, b: b0, s: -1 };
    const span = axis === "x" ? bw : bh, step = Math.max(0.5, span / CHART_W / 2);
    const scores: number[] = [];
    for (let si = -12; si <= 12; si++) {
      const a = a0 * (1 + si * 0.0015);
      for (let o = -24; o <= 24; o++) {
        const b = b0 + o * step;
        let s = 0;
        for (const p of pts) {
          if (axis === "x") { const X = a * p.x + b, Y = other[0] * p.y + other[1]; s += Math.abs(luma(img, X + 1, Y) - luma(img, X - 1, Y)); }
          else { const X = other[0] * p.x + other[1], Y = a * p.y + b; s += Math.abs(luma(img, X, Y + 1) - luma(img, X, Y - 1)); }
        }
        scores.push(s);
        if (s > best.s) best = { a, b, s };
      }
    }
    scores.sort((p, q) => p - q);
    return { ...best, ratio: best.s / Math.max(1e-9, scores[scores.length >> 1]) };
  };
  const ax0 = bw / CHART_W, ay0 = bh / CHART_H;
  const fx = search(vx, "x", ax0, left, [ay0, top]);
  const fy = search(hy, "y", ay0, top, [fx.a, fx.b]);
  const fx2 = search(vx, "x", fx.a, fx.b, [fy.a, fy.b]);
  if (Math.abs(fx2.a / fy.a - 1) > 0.02) notes.push(`The chart looks stretched (${((fx2.a / fy.a - 1) * 100).toFixed(1)}% wider than tall). Keep its 16:9 shape.`);
  return { ax: fx2.a, bx: fx2.b, ay: fy.a, by: fy.b, confidence: Math.min(fx2.ratio, fy.ratio), notes };
}

/** Trimmed mean colour of the central half of a box (in chart units). */
function sampleBox(img: Img, m: Mapping, x: number, y: number, w: number, h: number): RGB {
  const x0 = Math.round(m.ax * (x + w * 0.25) + m.bx), x1 = Math.round(m.ax * (x + w * 0.75) + m.bx);
  const y0 = Math.round(m.ay * (y + h * 0.25) + m.by), y1 = Math.round(m.ay * (y + h * 0.75) + m.by);
  const ch: number[][] = [[], [], []];
  for (let yy = Math.max(0, y0); yy <= Math.min(img.h - 1, y1); yy++) for (let xx = Math.max(0, x0); xx <= Math.min(img.w - 1, x1); xx++) {
    const i = (yy * img.w + xx) * 3; ch[0].push(img.d[i]); ch[1].push(img.d[i + 1]); ch[2].push(img.d[i + 2]);
  }
  return ch.map(v => {
    if (!v.length) return 0;
    v.sort((a, b) => a - b); const k = Math.floor(v.length * 0.1), s = v.slice(k, v.length - k || 1);
    return s.reduce((a, b) => a + b, 0) / s.length;
  }) as RGB;
}

/** Column profile through the middle of a gradient strip, one value per output pixel column. */
function gradientProfile(img: Img, m: Mapping, g: Gradient): { t: number; rgb: RGB }[] {
  const x0 = Math.ceil(m.ax * (g.x + 4) + m.bx), x1 = Math.floor(m.ax * (g.x + g.w - 5) + m.bx);
  const y0 = Math.round(m.ay * (g.y + g.h * 0.2) + m.by), y1 = Math.round(m.ay * (g.y + g.h * 0.8) + m.by);
  const out: { t: number; rgb: RGB }[] = [];
  for (let x = x0; x <= x1; x++) {
    const s: RGB = [0, 0, 0]; let n = 0;
    for (let y = y0; y <= y1; y++) { const i = (y * img.w + x) * 3; s[0] += img.d[i]; s[1] += img.d[i + 1]; s[2] += img.d[i + 2]; n++; }
    const cx = (x - m.bx) / m.ax;
    out.push({ t: (cx - g.x) / (g.w - 1), rgb: s.map(v => v / n) as RGB });
  }
  return out;
}

// ------------------------------------------------------------------ comparing

const lab = (c: RGB): Lab => rgbToLab([Math.min(1, Math.max(0, c[0])), Math.min(1, Math.max(0, c[1])), Math.min(1, Math.max(0, c[2]))]);
const dE = (a: RGB, b: RGB) => deltaE2000(lab(a), lab(b));
const mean = (a: number[]) => a.reduce((s, v) => s + v, 0) / Math.max(1, a.length);
const median = (a: number[]) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[s.length >> 1] : 0; };
const lumaOf = (c: RGB) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];

export interface PatchResult { patch: Patch; measured: RGB; expected: RGB; input: RGB; dE: number }
export interface RoundTripResult {
  look: KitLook; chart: KitChart; picked: "named" | "auto"; patches: PatchResult[]; mean: number; max: number; pass: boolean;
  findings: string[]; notes: string[]; banding: { id: string; worstStep: number; ripple: number }[];
}

/** twin: for the Color Managed chart, the same look's Rec.709-output LUT (to recognise it being used by mistake). */
interface Combo { look: KitLook; chart: KitChart; lut: Lut3D; twin?: Lut3D }

async function loadCombos(kit: string | null, looks: KitLook[], charts: KitChart[]): Promise<Combo[]> {
  const out: Combo[] = [];
  const load = async (look: KitLook, chart: KitChart): Promise<Lut3D> => {
    let text: string | null = null;
    if (kit) {
      for (const p of [path.join(kit, cubeFileName(look, chart)), path.join(kit, "luts", cubeFileName(look, chart)), path.join(kit, "1-Round-trip-test", "luts", cubeFileName(look, chart))]) {
        try { text = await fs.readFile(p, "utf8"); break; } catch { /* try next */ }
      }
      if (!text) throw new Error(`Couldn't find ${cubeFileName(look, chart)} in ${kit}`);
    } else text = await bakeKitCube(look, chart);
    return parseCube(text);
  };
  for (const look of looks) for (const chart of charts) {
    const twin = simpleTwin(chart);
    out.push({ look, chart, lut: await load(look, chart), twin: twin ? await load(look, twin) : undefined });
  }
  return out;
}

function compare(img: Img, m: Mapping, combo: Combo): { patches: PatchResult[]; mean: number; max: number } {
  const { patches } = chartLayout();
  const res = patches.map(p => {
    const input = encodeColour(p.rgb, combo.chart.space);
    const expected = display(combo.chart, applyCube(combo.lut, input));
    const measured = sampleBox(img, m, p.x, p.y, p.w, p.h);
    return { patch: p, measured, expected, input, dE: dE(measured, expected) };
  });
  const d = res.map(r => r.dE);
  return { patches: res, mean: mean(d), max: Math.max(...d) };
}

const hueDeg = (l: Lab) => (Math.atan2(l.b, l.a) * 180) / Math.PI;

/**
 * Resolve Color Managed test: which common set-up mistake does the picture look
 * like? Each is simulated patch by patch and compared with what came back.
 */
function managedMistakes(res: PatchResult[], combo: Combo): string | null {
  if (combo.chart.output !== "dwg") return null;
  const raw = (r: PatchResult) => applyCube(combo.lut, r.input);
  type Hyp = { why: string; at: (r: PatchResult) => RGB };
  const all: Hyp[] = [
    { at: r => resolveOutputToneMapped(raw(r)),
      why: "Highlights are compressed while shadows and mid-tones match: Resolve's tone mapping is on. In Project Settings > Color Management set Output DRT (older versions: Output tone mapping) to None, and Input DRT to None. (The check models DaVinci tone mapping approximately; the real curve differs in detail.)" },
    { at: r => resolveOutput(applyCube(combo.twin!, r.input)),
      why: "The picture is much brighter and flatter, like a log image converted twice: this is a Rec.709-output LUT (the 'Simple project' kind) used inside a Color Managed project, so Resolve's output transform is applied on top of a LUT that had already made Rec.709. Use the DWG Color Managed LUT here, or switch the project to DaVinci YRGB." },
    { at: r => raw(r),
      why: "The picture is dark, flat and log-looking: this DWG Color Managed LUT was used in a project that is NOT colour managed (DaVinci YRGB), so nothing turns its DaVinci Intermediate output into Rec.709. Set Color science to DaVinci YRGB Color Managed (timeline DaVinci WG/Intermediate, output Rec.709 Gamma 2.4), or use the Simple-project LUT." },
    { at: r => resolveOutput(applyCube(combo.lut, resolveInputFrom709(r.input))),
      why: "The chart was converted before the LUT: its Input Color Space is still Rec.709 Gamma 2.4 (Resolve's default for a TIFF). In the Media Pool right-click the chart > Input Color Space > DaVinci WG/Intermediate." },
  ];
  const hyps = all.filter((_, i) => i !== 1 || combo.twin);
  const meanNow = mean(res.map(r => r.dE));
  let best: { why: string; d: number } | null = null;
  for (const h of hyps) { const d = mean(res.map(r => dE(r.measured, h.at(r)))); if (!best || d < best.d) best = { why: h.why, d }; }
  if (best && best.d < 2.5 && best.d < meanNow * 0.5) return best.why;
  // No exact match: the shape of tone mapping (bright greys dimmer, dark greys right)
  const greys = res.filter(r => r.patch.group === "grey");
  const ratio = (r: PatchResult) => lumaOf(r.measured) / Math.max(1e-6, lumaOf(r.expected));
  const hi = greys.filter(r => lumaOf(r.expected) > 0.7), lo = greys.filter(r => lumaOf(r.expected) > 0.05 && lumaOf(r.expected) < 0.3);
  if (hi.length && lo.length && mean(hi.map(ratio)) < 0.93 && Math.abs(mean(lo.map(ratio)) - 1) < 0.08) return all[0].why;
  return null;
}

/** Plain-language reasons a comparison failed. */
function diagnose(res: PatchResult[], img: Img, m: Mapping, combo: Combo): { findings: string[]; banding: RoundTripResult["banding"] } {
  const f: string[] = [];
  const managed = managedMistakes(res, combo);
  if (managed) return { findings: [managed], banding: [] };
  // 1. Was the LUT applied at all, or only partly? Fit measured = input + k (expected - input)
  let num = 0, den = 0;
  for (const r of res) for (let c = 0; c < 3; c++) { const e = r.expected[c] - r.input[c]; num += (r.measured[c] - r.input[c]) * e; den += e * e; }
  const k = den > 1e-9 ? num / den : 1;
  const dIn = mean(res.map(r => dE(r.measured, r.input))), dEx = mean(res.map(r => r.dE));
  if (k < 0.15 || dIn < dEx * 0.5) return { findings: ["The LUT doesn't seem to be applied: the picture matches the untouched chart. Check the LUT is on the clip/node and its strength is 100%."], banding: [] };
  const partial = k < 0.9 || k > 1.12 ? `The LUT looks applied at about ${Math.round(k * 100)}% strength. Set its intensity/strength to 100%.` : null;

  // 2. Tone: greys. Linear fit (levels/brightness) and power fit (gamma)
  const greys = res.filter(r => r.patch.group === "grey");
  const mid = greys.filter(r => lumaOf(r.expected) > 0.06 && lumaOf(r.expected) < 0.94 && lumaOf(r.measured) > 0.005);
  const E = mid.map(r => lumaOf(r.expected)), M = mid.map(r => lumaOf(r.measured));
  if (E.length < 5 && partial) f.push(partial);
  if (E.length >= 5) {
    const me = mean(E), mm = mean(M);
    const a = E.reduce((s, e, i) => s + (e - me) * (M[i] - mm), 0) / Math.max(1e-9, E.reduce((s, e) => s + (e - me) ** 2, 0)), b = mm - a * me;
    const lx = E.map(Math.log), ly = M.map(Math.log), mlx = mean(lx), mly = mean(ly);
    const g = lx.reduce((s, x, i) => s + (x - mlx) * (ly[i] - mly), 0) / Math.max(1e-9, lx.reduce((s, x) => s + (x - mlx) ** 2, 0));
    const lin = M.map((v, i) => v - (a * E[i] + b)), pow = M.map((v, i) => v - Math.exp(mly + g * (lx[i] - mlx)));
    const rms = (v: number[]) => Math.sqrt(mean(v.map(x => x * x)));
    const black = greys[0], white = greys[greys.length - 1];
    const lifted = lumaOf(black.measured) - lumaOf(black.expected), dimmed = lumaOf(white.expected) - lumaOf(white.measured);
    const levels = (lifted > 0.03 && dimmed > 0.03 && Math.abs(a - 0.86) < 0.08) || (lifted < -0.03 && dimmed < -0.03 && a > 1.1);
    if (partial && !levels) f.push(partial);
    if (lifted > 0.03 && dimmed > 0.03 && Math.abs(a - 0.86) < 0.08) f.push(`Blacks are lifted and whites dimmed together (black ${Math.round(lumaOf(black.measured) * 255)}, white ${Math.round(lumaOf(white.measured) * 255)} of 255): a video-levels (16-235) vs full-range mix-up. In Resolve's Deliver page set Data Levels to Full (or Auto for TIFF/PNG); in other apps export as an image, not a video.`);
    else if (lifted < -0.03 && dimmed < -0.03 && a > 1.1) f.push("Shadows crushed and highlights clipped together: full-range pixels were read as video levels (16-235). Set the clip's Data Levels to Full in Resolve.");
    else if (Math.abs(g - 1) > 0.035 && rms(pow) <= rms(lin) * 1.2) f.push(`The mid-tones are ${g > 1 ? "darker" : "lighter"} than they should be (gamma off by a factor of ${g.toFixed(2)}${Math.abs(g - 2.4 / 2.2) < 0.03 || Math.abs(g - 2.2 / 2.4) < 0.03 ? ", exactly the gap between Gamma 2.2 and 2.4" : ""}). ${combo.chart.output === "dwg" ? "Check the Color Managed set-up: timeline DaVinci WG/Intermediate, output Rec.709 Gamma 2.4, Output DRT None, and the chart's Input Color Space DaVinci WG/Intermediate." : "Usually colour management: in Resolve use DaVinci YRGB (not Color Managed) with timeline and output both Rec.709 Gamma 2.4, and leave the clip's input colour space alone. (Or, for a Color Managed project, use the DWG Color Managed LUTs.)"}`);
    else if (Math.abs(a - 1) > 0.05 || Math.abs(b) > 0.03) f.push(`Brightness/contrast is off (measured ≈ ${a.toFixed(2)} × expected ${b >= 0 ? "+" : "-"} ${Math.abs(b).toFixed(3)}). Something else on the clip changes exposure or contrast: an extra node, an auto adjustment or a filter.`);
  }

  // 3. Colour cast on the neutral greys
  const neutral = greys.filter(r => lumaOf(r.expected) > 0.1 && lumaOf(r.expected) < 0.9);
  const da = mean(neutral.map(r => lab(r.measured).a - lab(r.expected).a)), db = mean(neutral.map(r => lab(r.measured).b - lab(r.expected).b));
  if (Math.hypot(da, db) > 1.2) {
    const dir = [db > 0.8 ? "warmer/yellower" : db < -0.8 ? "cooler/bluer" : "", da > 0.8 ? "more magenta" : da < -0.8 ? "greener" : ""].filter(Boolean).join(" and ");
    f.push(`The greys have a colour cast: ${dir} than Kinora's (Δa* ${da.toFixed(1)}, Δb* ${db.toFixed(1)}). Look for a white-balance or tint change, a second LUT, or an auto colour fix.`);
  }
  // 4. Saturation and hue on the colour patches
  const col = res.filter(r => r.patch.group !== "grey" && Math.hypot(lab(r.expected).a, lab(r.expected).b) > 12);
  const ratio = median(col.map(r => { const a = lab(r.measured), e = lab(r.expected); return Math.hypot(a.a, a.b) / Math.hypot(e.a, e.b); }));
  if (ratio > 1.06 || ratio < 0.94) f.push(`Colours are ${ratio > 1 ? "more" : "less"} saturated than Kinora's (about ${Math.round((ratio - 1) * 100)}%). Usually a colour-space tag (Display P3 vs Rec.709/sRGB) being converted on import or export, or a saturation setting.`);
  const dh = median(col.map(r => { let d = hueDeg(lab(r.measured)) - hueDeg(lab(r.expected)); if (d > 180) d -= 360; if (d < -180) d += 360; return d; }));
  if (Math.abs(dh) > 3) f.push(`Hues are rotated by about ${dh.toFixed(0)}°. For video this is usually the wrong YUV matrix (Rec.601 vs Rec.709) when the app wrote or read the file.`);
  // 5. Clipping
  let hiClip = 0, loClip = 0;
  for (const r of res) for (let c = 0; c < 3; c++) {
    if (r.expected[c] < 0.95 && r.measured[c] > 0.995) hiClip++;
    if (r.expected[c] > 0.03 && r.measured[c] < 0.004) loClip++;
  }
  if (hiClip >= 2) f.push(`${hiClip} patch channels are clipped to pure white that shouldn't be. Highlights are being pushed past white (an extra gain, or video levels expanded twice).`);
  if (loClip >= 2) f.push(`${loClip} patch channels are crushed to pure black that shouldn't be.`);
  // 6. Banding on the smooth gradients
  const banding: RoundTripResult["banding"] = [];
  for (const g of chartLayout().gradients) {
    const prof = gradientProfile(img, m, g);
    if (prof.length < 50) continue;
    const meas = prof.map(p => lumaOf(p.rgb) * 255), exp = prof.map(p => lumaOf(display(combo.chart, applyCube(combo.lut, encodeColour(gradientAt(g, Math.min(1, Math.max(0, p.t))), combo.chart.space)))) * 255);
    // Residual after removing a slow trend: a staircase shows up as a sawtooth
    const r = meas.map((v, i) => v - exp[i]), win = Math.max(5, Math.round(prof.length / 40));
    const det = r.map((_, i) => { const s = r.slice(Math.max(0, i - win), i + win + 1); return r[i] - mean(s); });
    let worst = 0;
    for (let i = 1; i < meas.length; i++) { const step = Math.abs(meas[i] - meas[i - 1]) - Math.abs(exp[i] - exp[i - 1]); worst = Math.max(worst, step); }
    const ripple = Math.max(...det.slice(win, -win)) - Math.min(...det.slice(win, -win));
    banding.push({ id: g.id, worstStep: worst, ripple });
    if (worst > 3 || ripple > 4) f.push(`Banding in the ${g.name}: steps of up to ${worst.toFixed(1)} levels (of 255) where it should be smooth. Export 16-bit TIFF or PNG, or a higher-quality video; an 8-bit pipeline with a strong LUT can also do this.`);
  }
  return { findings: f, banding };
}

export async function measure(file: string, opts: { kit?: string | null; look?: string; chart?: string; work?: string } = {}): Promise<RoundTripResult> {
  const work = opts.work ?? path.join(os.tmpdir(), "kinora-roundtrip");
  const { img, info } = await readImage(file, work);
  const base = path.basename(file).toLowerCase();
  const lookKey = opts.look ?? KIT_LOOKS.find(l => base.includes(`__${l.key}`) || base.includes(`_${l.key}_`) || base.includes(`-${l.key}-`))?.key;
  const chartKey = opts.chart ?? [...KIT_CHARTS].sort((a, b) => b.key.length - a.key.length).find(c => base.includes(c.key))?.key;
  const looks = lookKey ? KIT_LOOKS.filter(l => l.key === lookKey) : KIT_LOOKS;
  const charts = chartKey ? KIT_CHARTS.filter(c => c.key === chartKey) : KIT_CHARTS;
  if (!looks.length) throw new Error(`Unknown look "${lookKey}". Use one of: ${KIT_LOOKS.map(l => l.key).join(", ")}`);
  if (!charts.length) throw new Error(`Unknown chart "${chartKey}". Use one of: ${KIT_CHARTS.map(c => c.key).join(", ")}`);
  const combos = await loadCombos(opts.kit ?? null, looks, charts);
  const m = findChart(img);
  const notes = [`Read ${path.basename(file)}: ${img.w}x${img.h}, ${info.bits}-bit, ${info.source}, ${info.colourNote}.`, ...m.notes];
  if (m.confidence < 1.6) notes.push("The chart was hard to find in this picture. Export the whole frame with the chart filling it (16:9), with no zoom, crop, titles or effects.");
  let best: { combo: Combo; r: ReturnType<typeof compare> } | null = null;
  for (const combo of combos) { const r = compare(img, m, combo); if (!best || r.mean < best.r.mean) best = { combo, r }; }
  const { combo, r } = best!;
  const pass = r.mean <= PASS_MEAN && r.max <= PASS_MAX;
  const diag = diagnose(r.patches, img, m, combo);
  const findings = pass ? [] : diag.findings, bandCheck = diag.banding;
  if (pass && bandCheck.some(b => b.worstStep > 3 || b.ripple > 4)) findings.push("Patches match, but the smooth gradients show banding: fine for this test, but use 16-bit exports for real work.");
  if (!pass && !findings.length) {
    const worst = [...r.patches].sort((a, b) => b.dE - a.dE).slice(0, 3).map(p => p.patch.name).join(", ");
    findings.push(`No single cause stands out. The patches that differ most: ${worst}. Try a 16-bit TIFF export, tetrahedral LUT interpolation, and no other nodes or filters.`);
  }
  return { look: combo.look, chart: combo.chart, picked: lookKey && chartKey ? "named" : "auto", patches: r.patches, mean: r.mean, max: r.max, pass, findings, notes, banding: bandCheck };
}

export function printReport(res: RoundTripResult, all = false) {
  const line = "-".repeat(72);
  console.log(line);
  for (const n of res.notes) console.log(`  ${n}`);
  console.log(`  Compared with: ${res.look.name} on the ${res.chart.name} chart${res.picked === "auto" ? " (picked automatically as the closest)" : ""}`);
  console.log(line);
  const groups: [string, string][] = [["grey", "Grey ramp (21)"], ["checker", "Colour checker (24)"], ["skin", "Skin tones (12)"], ["hue", "Saturated hues (24)"]];
  for (const [g, label] of groups) {
    const d = res.patches.filter(p => p.patch.group === g).map(p => p.dE);
    console.log(`  ${label.padEnd(22)} mean ΔE00 ${mean(d).toFixed(2).padStart(5)}   worst ${Math.max(...d).toFixed(2).padStart(5)}`);
  }
  console.log(line);
  const list = all ? res.patches : [...res.patches].sort((a, b) => b.dE - a.dE).slice(0, 8);
  console.log(all ? "  Every patch:" : "  Patches that differ most:");
  const hex = (c: RGB) => c.map(v => Math.round(Math.min(1, Math.max(0, v)) * 255).toString().padStart(3)).join(" ");
  for (const p of list) console.log(`  ${p.patch.id.padEnd(6)} ${p.patch.name.padEnd(16)} ΔE00 ${p.dE.toFixed(2).padStart(5)}   got ${hex(p.measured)}   expected ${hex(p.expected)}`);
  console.log(line);
  console.log(`  ALL ${res.patches.length} PATCHES: mean ΔE00 ${res.mean.toFixed(2)}, worst ${res.max.toFixed(2)}  (pass: mean ≤ ${PASS_MEAN}, worst ≤ ${PASS_MAX})`);
  console.log(`  VERDICT: ${res.pass ? "PASS - the app applies this Kinora LUT the way Kinora does." : "FAIL - the app's result differs from Kinora's."}`);
  for (const f of res.findings) console.log(`   * ${f}`);
  console.log(line);
}

export async function writeCsv(res: RoundTripResult, file: string) {
  const rows = ["patch,name,group,dE00,got_r,got_g,got_b,expected_r,expected_g,expected_b"];
  for (const p of res.patches) rows.push([p.patch.id, `"${p.patch.name}"`, p.patch.group, p.dE.toFixed(3), ...p.measured.map(v => (v * 255).toFixed(1)), ...p.expected.map(v => (v * 255).toFixed(1))].join(","));
  await fs.writeFile(file, rows.join("\n") + "\n");
}

// ------------------------------------------------------------------ self-test

async function ff(args: string[], cwd?: string) { await execp(ffmpegPath(), ["-v", "error", "-y", ...args], { cwd, maxBuffer: 64 << 20 }); }

async function selftest() {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "kinora-selftest-"));
  console.log(`Self-test files in ${dir}\n`);
  const k1 = KIT_LOOKS[0], rec = KIT_CHARTS[0], di = KIT_CHARTS[1], dwg = KIT_CHARTS.find(c => c.output === "dwg")!;
  const chart = await renderChart("Kinora test chart v1 - Rec.709 Gamma 2.4");
  await writeImage(chart, path.join(dir, `${chartFileBase(rec)}.tif`), "tiff16");
  const diChart = encodeImage(chart, di.space);
  await writeImage(diChart, path.join(dir, `${chartFileBase(di)}.tif`), "tiff16");
  await writeImage(encodeImage(chart, dwg.space), path.join(dir, `${chartFileBase(dwg)}.tif`), "tiff16");
  for (const [look, ch] of [[k1, rec], [k1, di], [KIT_LOOKS[1], rec], [k1, dwg], [KIT_LOOKS[1], dwg], [KIT_LOOKS[1], di]] as const) await fs.writeFile(path.join(dir, cubeFileName(look, ch)), await bakeKitCube(look, ch));

  // An independent LUT implementation (ffmpeg's lut3d) plays the editing app
  const viaFfmpeg = async (src: string, cube: string, out: string, extra = "", interp = "tetrahedral", pix = "rgb48le") =>
    ff(["-i", src, "-vf", `lut3d=file=${cube}:interp=${interp}${extra}`, "-pix_fmt", pix, out], dir);
  // Resolve's colour management after the node tree, simulated in code (16-bit TIFF in and out)
  const viaJs = async (src: string, out: string, fn: (c: RGB) => RGB) => {
    const { img } = await readImage(path.join(dir, src), dir);
    for (let i = 0; i < img.d.length; i += 3) { const v = fn([img.d[i], img.d[i + 1], img.d[i + 2]]); img.d[i] = v[0]; img.d[i + 1] = v[1]; img.d[i + 2] = v[2]; }
    await writeImage(img, path.join(dir, out), "tiff16");
  };
  const t = KIT_LOOKS[1];
  const cases: { name: string; file: string; expect: boolean; make: () => Promise<void> }[] = [
    { name: "K-1 via ffmpeg, 16-bit TIFF, letterboxed in a 2000x1300 frame", file: "app__k1__rec709.tif", expect: true,
      make: () => viaFfmpeg(`${chartFileBase(rec)}.tif`, cubeFileName(k1, rec), "app__k1__rec709.tif", ",scale=1728:972,pad=2000:1300:136:164:black") },
    { name: "K-1 via ffmpeg, trilinear, 8-bit PNG", file: "app-tri__k1__rec709.png", expect: true,
      make: () => viaFfmpeg(`${chartFileBase(rec)}.tif`, cubeFileName(k1, rec), "app-tri__k1__rec709.png", "", "trilinear", "rgb24") },
    { name: "Teal & Orange via ffmpeg, look picked automatically", file: "unnamed-export.tif", expect: true,
      make: () => viaFfmpeg(`${chartFileBase(rec)}.tif`, cubeFileName(KIT_LOOKS[1], rec), "unnamed-export.tif") },
    { name: "K-1 on the DaVinci Intermediate chart", file: "app__k1__davinci-intermediate.tif", expect: true,
      make: () => viaFfmpeg(`${chartFileBase(di)}.tif`, cubeFileName(k1, di), "app__k1__davinci-intermediate.tif") },
    { name: "K-1 as an H.264 video (CapCut-style export)", file: "app__k1__rec709.mp4", expect: true,
      make: () => ff(["-loop", "1", "-t", "2", "-i", `${chartFileBase(rec)}.tif`, "-vf", `lut3d=file=${cubeFileName(k1, rec)},scale=out_color_matrix=bt709:out_range=tv,format=yuv420p`,
        "-c:v", "libx264", "-crf", "10", "-color_primaries", "bt709", "-color_trc", "bt709", "-colorspace", "bt709", "-color_range", "tv", "app__k1__rec709.mp4"], dir) },
    { name: "K-1 as an iPhone-style JPEG tagged Display P3", file: "iphone__k1__rec709.jpg", expect: true,
      make: async () => { await sharp(path.join(dir, "app-tri__k1__rec709.png")).withIccProfile("p3").jpeg({ quality: 90 }).toFile(path.join(dir, "iphone__k1__rec709.jpg")); } },
    { name: "RESOLVE COLOR MANAGED: K-1 DWG LUT via ffmpeg, then Resolve's DWG -> Rec.709 Gamma 2.4 output (DRT None)", file: "rcm__k1__dwg-managed.tif", expect: true,
      make: async () => { await viaFfmpeg(`${chartFileBase(dwg)}.tif`, cubeFileName(k1, dwg), "rcm-node__k1.tif"); await viaJs("rcm-node__k1.tif", "rcm__k1__dwg-managed.tif", resolveOutput); } },
    { name: "RESOLVE COLOR MANAGED: Teal & Orange, trilinear, 8-bit PNG", file: "rcm-tri__teal-orange__dwg-managed.png", expect: true,
      make: async () => { await viaFfmpeg(`${chartFileBase(dwg)}.tif`, cubeFileName(t, dwg), "rcm-node__to.tif", "", "trilinear");
        await viaJs("rcm-node__to.tif", "rcm-tri16.tif", resolveOutput); await ff(["-i", "rcm-tri16.tif", "-pix_fmt", "rgb24", "rcm-tri__teal-orange__dwg-managed.png"], dir); } },
    { name: "RCM MISTAKE: Output DRT (tone mapping) left on - approximate DaVinci tone mapping", file: "rcm-tonemap__k1__dwg-managed.tif", expect: false,
      make: () => viaJs("rcm-node__k1.tif", "rcm-tonemap__k1__dwg-managed.tif", resolveOutputToneMapped) },
    { name: "RCM MISTAKE: Teal & Orange Simple-project (Rec.709-output) LUT used inside colour management", file: "rcm-double__teal-orange__dwg-managed.tif", expect: false,
      make: async () => { await viaFfmpeg(`${chartFileBase(dwg)}.tif`, cubeFileName(t, di), "rcm-double-node.tif"); await viaJs("rcm-double-node.tif", "rcm-double__teal-orange__dwg-managed.tif", resolveOutput); } },
    { name: "RCM MISTAKE: DWG LUT in a project that isn't colour managed", file: "yrgb-dwglut__k1__dwg-managed.tif", expect: false,
      make: async () => { await fs.copyFile(path.join(dir, "rcm-node__k1.tif"), path.join(dir, "yrgb-dwglut__k1__dwg-managed.tif")); } },
    { name: "RCM MISTAKE: chart's Input Color Space left at Rec.709 Gamma 2.4", file: "rcm-input709__k1__dwg-managed.tif", expect: false,
      make: async () => { await viaJs(`${chartFileBase(dwg)}.tif`, "rcm-in709.tif", resolveInputFrom709); await viaFfmpeg("rcm-in709.tif", cubeFileName(k1, dwg), "rcm-in709-node.tif");
        await viaJs("rcm-in709-node.tif", "rcm-input709__k1__dwg-managed.tif", resolveOutput); } },
    { name: "MIS-GAMMA: K-1 result shown as Gamma 2.2 instead of 2.4", file: "bad-gamma__k1__rec709.tif", expect: false,
      make: () => ff(["-i", "app__k1__rec709.tif", "-vf", `lutrgb=r='65535*pow(val/65535\\,2.4/2.2)':g='65535*pow(val/65535\\,2.4/2.2)':b='65535*pow(val/65535\\,2.4/2.2)'`, "-pix_fmt", "rgb48le", "bad-gamma__k1__rec709.tif"], dir) },
    { name: "VIDEO LEVELS: full-range result squeezed to 16-235", file: "bad-levels__k1__rec709.tif", expect: false,
      make: () => ff(["-i", "app__k1__rec709.tif", "-vf", `lutrgb=r='val*219/255+16*257':g='val*219/255+16*257':b='val*219/255+16*257'`, "-pix_fmt", "rgb48le", "bad-levels__k1__rec709.tif"], dir) },
    { name: "NO LUT: the untouched chart", file: "nolut__k1__rec709.tif", expect: false,
      make: async () => { await fs.copyFile(path.join(dir, `${chartFileBase(rec)}.tif`), path.join(dir, "nolut__k1__rec709.tif")); } },
    { name: "BANDING: K-1 posterised to 6 bits", file: "banding__k1__rec709.png", expect: false,
      make: () => ff(["-i", "app__k1__rec709.tif", "-vf", `lutrgb=r='bitand(val\\,64512)':g='bitand(val\\,64512)':b='bitand(val\\,64512)'`, "-pix_fmt", "rgb48le", "banding__k1__rec709.png"], dir) },
  ];
  let ok = 0;
  const summary: string[] = [];
  for (const c of cases) {
    await c.make();
    const res = await measure(path.join(dir, c.file), { work: dir });
    console.log(`\n### ${c.name}`);
    printReport(res);
    const right = res.pass === c.expect;
    if (right) ok++;
    summary.push(`${right ? "ok  " : "BAD "} ${res.pass ? "PASS" : "FAIL"} mean ${res.mean.toFixed(2)} max ${res.max.toFixed(2)}  ${c.name}${res.findings[0] ? `\n        -> ${res.findings[0].slice(0, 140)}` : ""}`);
  }
  console.log("\nSELF-TEST SUMMARY");
  for (const s of summary) console.log("  " + s);
  console.log(`\n${ok}/${cases.length} cases behaved as expected.`);
  if (ok !== cases.length) process.exitCode = 1;
}

// ------------------------------------------------------------------ CLI

async function main() {
  const args = process.argv.slice(2);
  if (args.includes("--selftest")) return selftest();
  const get = (k: string) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : undefined; };
  const file = args.find((a, i) => !a.startsWith("--") && !["--kit", "--look", "--chart"].includes(args[i - 1]));
  if (!file) {
    console.log("Usage: npx tsx scripts/validate-roundtrip.ts <exported still or video> [--kit <kit folder>] [--look k1|teal-orange|pastel] [--chart rec709|davinci-intermediate|applelog] [--all]");
    console.log("       npx tsx scripts/validate-roundtrip.ts --selftest");
    process.exitCode = 2; return;
  }
  const res = await measure(path.resolve(file), { kit: get("--kit") ? path.resolve(get("--kit")!) : null, look: get("--look"), chart: get("--chart") });
  printReport(res, args.includes("--all"));
  const csv = `${file}.roundtrip.csv`;
  await writeCsv(res, csv);
  console.log(`  Patch-by-patch numbers saved to ${csv}`);
  process.exitCode = res.pass ? 0 : 1;
}

main().catch(e => { console.error(e instanceof Error ? e.message : e); process.exitCode = 2; });
