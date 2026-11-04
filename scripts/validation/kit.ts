/**
 * Shared pieces of the Kinora validation kit: the test chart (layout and
 * pixels), the looks the kit ships, LUT baking from the current engine, log
 * encodings of the chart, and image read/write helpers.
 *
 * Used by scripts/validation/make-kit.ts (builds the kit) and
 * scripts/validate-roundtrip.ts (measures a still that came back from an app).
 */
import fs from "node:fs/promises";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { createRequire } from "node:module";
import sharp from "sharp";
import { DEFAULT_PARAMS, bakeLut, lookOnly, pickLook, toLinear, writeCube, LOOKS, type LabParams } from "../../client/src/lib/lab/pipeline";
import { bakeLogLut, writeLogCube } from "../../client/src/lib/lab/logexport";
import { LOG_SPACES, dwgIntermediateToRec709g24, rec709g24ToDwgIntermediate, type LogSpace } from "../../client/src/lib/lab/logspaces";
import { readCube, applyLut, labToRgb, type Lut3D, type Interp } from "../../packages/color-core/src/index";

export type RGB = [number, number, number];

// ------------------------------------------------------------------ chart layout

export const CHART_W = 1920;
export const CHART_H = 1080;
export const CHART_VERSION = "v1";

export type PatchGroup = "grey" | "checker" | "skin" | "hue";
export interface Patch { id: string; name: string; group: PatchGroup; x: number; y: number; w: number; h: number; rgb: RGB }
export interface Gradient { id: string; name: string; x: number; y: number; w: number; h: number; from: RGB; to: RGB }

/** Surround: mid grey (18% scene grey in sRGB code). */
export const SURROUND: RGB = [0.4614, 0.4614, 0.4614];

/** Colour-checker-like patches: the widely published sRGB values for the 24 classic patch colours. */
const CHECKER: [string, number, number, number][] = [
  ["dark skin", 115, 82, 68], ["light skin", 194, 150, 130], ["blue sky", 98, 122, 157], ["foliage", 87, 108, 67],
  ["blue flower", 133, 128, 177], ["bluish green", 103, 189, 170], ["orange", 214, 126, 44], ["purplish blue", 80, 91, 166],
  ["moderate red", 193, 90, 99], ["purple", 94, 60, 108], ["yellow green", 157, 188, 64], ["orange yellow", 224, 163, 46],
  ["blue", 56, 61, 150], ["green", 70, 148, 73], ["red", 175, 54, 60], ["yellow", 231, 199, 31],
  ["magenta", 187, 86, 149], ["cyan", 8, 133, 161], ["white", 243, 243, 242], ["neutral 8", 200, 200, 200],
  ["neutral 6.5", 160, 160, 160], ["neutral 5", 122, 122, 121], ["neutral 3.5", 85, 85, 85], ["black", 52, 52, 52],
];

/** Skin tones from very light to very deep: CIELAB lightness, chroma and hue chosen along the real skin range. */
function skinTones(): { name: string; rgb: RGB }[] {
  const out: { name: string; rgb: RGB }[] = [];
  for (let i = 0; i < 12; i++) {
    const t = i / 11;
    const L = 84 - t * 60;                       // 84 (very light) .. 24 (very deep)
    const C = 15 + 12 * Math.sin(Math.PI * Math.min(1, t * 1.3)) + 4 * t; // fuller in the middle
    const h = (58 - 10 * t) * Math.PI / 180;     // a little more yellow when light, redder when deep
    const v = labToRgb({ l: L, a: C * Math.cos(h), b: C * Math.sin(h) });
    out.push({ name: `skin ${i + 1}`, rgb: [v[0], v[1], v[2]] });
  }
  return out;
}

function hsv(h: number, s: number, v: number): RGB {
  const f = (n: number) => { const k = (n + h / 60) % 6; return v - v * s * Math.max(0, Math.min(k, 4 - k, 1)); };
  return [f(5), f(3), f(1)];
}

export interface ChartLayout { patches: Patch[]; gradients: Gradient[]; fiducials: { x: number; y: number; s: number }[] }

export function chartLayout(): ChartLayout {
  const patches: Patch[] = [];
  const gap = 6;
  const L = 100, R = 1820;
  // Row 1: 21-step grey ramp, equal code steps 0..1
  { const n = 21, w = (R - L) / n;
    for (let i = 0; i < n; i++) {
      const v = i / (n - 1);
      patches.push({ id: `G${String(i).padStart(2, "0")}`, name: `grey ${Math.round(v * 100)}%`, group: "grey",
        x: Math.round(L + i * w + gap / 2), y: 90, w: Math.round(w - gap), h: 110, rgb: [v, v, v] });
    } }
  // Block 2 left: 6x4 colour checker
  CHECKER.forEach(([name, r, g, b], i) => {
    const col = i % 6, row = Math.floor(i / 6), w = 120, h = 90;
    patches.push({ id: `C${String(i + 1).padStart(2, "0")}`, name, group: "checker",
      x: L + col * w + gap / 2, y: 230 + row * h + gap / 2, w: w - gap, h: h - gap, rgb: [r / 255, g / 255, b / 255] });
  });
  // Block 2 right top: 12 skin tones, 6x2
  skinTones().forEach((s, i) => {
    const col = i % 6, row = Math.floor(i / 6), w = 160, h = 85;
    patches.push({ id: `S${String(i + 1).padStart(2, "0")}`, name: s.name, group: "skin",
      x: 860 + col * w + gap / 2, y: 230 + row * h + gap / 2, w: w - gap, h: h - gap, rgb: s.rgb });
  });
  // Block 2 right bottom: 12 saturated hues + 12 softer hues
  for (let row = 0; row < 2; row++) for (let i = 0; i < 12; i++) {
    const w = 80, h = 95, hue = i * 30;
    const rgb = row === 0 ? hsv(hue, 1, 1) : hsv(hue, 0.55, 0.75);
    patches.push({ id: `H${row ? "s" : "f"}${String(hue).padStart(3, "0")}`, name: `${row ? "soft" : "full"} hue ${hue}`, group: "hue",
      x: 860 + i * w + gap / 2, y: 400 + row * h + gap / 2, w: w - gap, h: h - gap, rgb });
  }
  const gradients: Gradient[] = [
    { id: "ramp", name: "neutral gradient 0-100%", x: L, y: 630, w: R - L, h: 100, from: [0, 0, 0], to: [1, 1, 1] },
    { id: "shadow", name: "shadow gradient 0-25%", x: L, y: 750, w: R - L, h: 80, from: [0, 0, 0], to: [0.25, 0.25, 0.25] },
    { id: "sky", name: "sky gradient", x: L, y: 850, w: R - L, h: 80, from: [0.05, 0.12, 0.32], to: [0.78, 0.86, 0.96] },
  ];
  const s = 60, m = 20;
  const fiducials = [{ x: m, y: m, s }, { x: CHART_W - m - s, y: m, s }, { x: m, y: CHART_H - m - s, s }, { x: CHART_W - m - s, y: CHART_H - m - s, s }];
  return { patches, gradients, fiducials };
}

export const gradientAt = (g: Gradient, t: number): RGB => [0, 1, 2].map(i => g.from[i] + (g.to[i] - g.from[i]) * t) as RGB;

/** An RGB float image, 0..1 code values, interleaved. */
export interface Img { w: number; h: number; d: Float32Array }

/** Render the Rec.709 (display-referred code value) chart. */
export async function renderChart(label: string): Promise<Img> {
  const { patches, gradients, fiducials } = chartLayout();
  const w = CHART_W, h = CHART_H, d = new Float32Array(w * h * 3);
  const fill = (x0: number, y0: number, ww: number, hh: number, c: RGB) => {
    for (let y = y0; y < y0 + hh; y++) for (let x = x0; x < x0 + ww; x++) { const i = (y * w + x) * 3; d[i] = c[0]; d[i + 1] = c[1]; d[i + 2] = c[2]; }
  };
  fill(0, 0, w, h, SURROUND);
  for (const p of patches) fill(p.x, p.y, p.w, p.h, p.rgb);
  for (const g of gradients) for (let x = 0; x < g.w; x++) fill(g.x + x, g.y, 1, g.h, gradientAt(g, x / (g.w - 1)));
  for (const f of fiducials) { fill(f.x, f.y, f.s, f.s, [1, 1, 1]); fill(f.x + f.s / 4, f.y + f.s / 4, f.s / 2, f.s / 2, [0, 0, 0]); }
  // Label in the bottom margin (outside every measured area)
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="60"><text x="120" y="38" font-family="DejaVu Sans, Helvetica, Arial, sans-serif" font-size="26" fill="#fff">${label.replace(/&/g, "&amp;").replace(/</g, "&lt;")}</text></svg>`;
  const { data, info } = await sharp(Buffer.from(svg)).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const top = 1000;
  for (let y = 0; y < info.height; y++) for (let x = 0; x < info.width; x++) {
    const a = data[(y * info.width + x) * 4 + 3] / 255; if (!a) continue;
    const i = ((top + y) * w + x) * 3; for (let c = 0; c < 3; c++) d[i + c] = d[i + c] * (1 - a) + 0.85 * a;
  }
  return { w, h, d };
}

// ------------------------------------------------------------------ looks and charts

export interface KitLook { key: string; id: string; name: string; why: string }
export const KIT_LOOKS: KitLook[] = [
  { key: "k1", id: "kinora-k1", name: "K-1 Kinora Print", why: "the house look: a print film, gentle" },
  { key: "teal-orange", id: "style-teal-orange", name: "Teal & Orange", why: "strong colour push: teal shadows, warm skin" },
  { key: "pastel", id: "style-pastel", name: "Pastel High-Key", why: "bright and soft: lifted, pink-and-mint tints" },
];

/**
 * A kit chart. `output: "dwg"` marks the Resolve Color Managed test: the LUT
 * outputs DaVinci WG/Intermediate and the picture that matters is what
 * Resolve's output transform (Rec.709 Gamma 2.4, Output DRT None) makes of it.
 */
export interface KitChart { key: string; name: string; space: LogSpace | null; note: string; output?: "dwg" }
export const KIT_CHARTS: KitChart[] = [
  { key: "rec709", name: "Rec.709 (Gamma 2.4)", space: null, note: "normal video and photos" },
  { key: "davinci-intermediate", name: "DaVinci Intermediate / DaVinci Wide Gamut", space: LOG_SPACES.find(s => s.id === "davinci-intermediate")!, note: "for the DaVinci Intermediate LUTs" },
  { key: "applelog", name: "Apple Log (Rec.2020)", space: LOG_SPACES.find(s => s.id === "applelog")!, note: "for the Apple Log LUTs (iPhone 15 Pro and later)" },
  { key: "dwg-managed", name: "DaVinci WG/Intermediate in a Color Managed project", space: LOG_SPACES.find(s => s.id === "davinci-intermediate")!, output: "dwg",
    note: "for the DWG Color Managed LUTs (DWG in, DWG out; Resolve's output transform makes the Rec.709)" },
];

/** The chart whose Rec.709-output LUT a Color Managed chart's LUT replaces (same input, same look). */
export const simpleTwin = (chart: KitChart): KitChart | undefined =>
  chart.output === "dwg" ? KIT_CHARTS.find(c => !c.output && c.space?.id === chart.space?.id) : undefined;

/**
 * Resolve's output transform in a DaVinci WG/Intermediate Color Managed project
 * with Output DRT None: DaVinci Intermediate -> DWG -> Rec.709 -> Gamma 2.4.
 */
export const resolveOutput = (c: RGB): RGB => dwgIntermediateToRec709g24(c) as RGB;

/**
 * The same output with Resolve's "DaVinci" tone mapping left on. AN APPROXIMATION:
 * Blackmagic doesn't publish the DaVinci DRT. Modelled as a hue-preserving shoulder
 * on the brightest channel in linear DWG that leaves everything up to 18% grey
 * alone and maps 1000 nits (Resolve's default timeline luminance) to 100-nit
 * white, so 100-nit white lands near 61 nits. The real curve differs in detail;
 * the diagnosis only needs "highlights compressed, shadows untouched".
 */
export function resolveOutputToneMapped(c: RGB): RGB {
  const lin = c.map(v => LOG_SPACES[0].decode(v)) as RGB;
  const k = 0.18, A = 1 - k, Lmax = 10, cc = (A * (Lmax - k)) / (Lmax - k - A);
  const m = Math.max(lin[0], lin[1], lin[2]);
  const f = m <= k ? m : k + A * ((m - k) / (m - k + cc)) * ((Lmax - k + cc) / (Lmax - k));
  const s = m > 1e-9 ? f / m : 1;
  return resolveOutput(lin.map(v => LOG_SPACES[0].encode(v * s)) as RGB);
}

/** Resolve's input transform for a clip left tagged Rec.709 Gamma 2.4 in a DWG project (the chart would be converted before the LUT). */
export const resolveInputFrom709 = (c: RGB): RGB => rec709g24ToDwgIntermediate(c) as RGB;

/** What the viewer sees from a LUT's output: itself, or Resolve's output transform of it for the Color Managed chart. */
export const display = (chart: KitChart, c: RGB): RGB => (chart.output === "dwg" ? resolveOutput(c) : c);

/** Kinora's default export sizes: 33 points for the plain Cube LUT, 65 for the log (Resolve) LUTs. */
export const lutSize = (chart: KitChart) => (chart.space ? 65 : 33);

export function lookParams(lookId: string): LabParams {
  if (!LOOKS.some(l => l.id === lookId)) throw new Error(`Unknown look ${lookId}`);
  return lookOnly({ ...DEFAULT_PARAMS, ...pickLook(DEFAULT_PARAMS, lookId) } as LabParams);
}

/** .cube text exactly as Kinora exports it for this look and input. */
export async function bakeKitCube(look: KitLook, chart: KitChart): Promise<string> {
  const p = lookParams(look.id);
  const n = lutSize(chart);
  if (!chart.space) return writeCube(bakeLut(p, null, n), n, `Kinora ${look.name}`);
  if (chart.output === "dwg") return writeLogCube(await bakeLogLut(p, null, chart.space, n, undefined, "dwg"), n, look.name, chart.space, "dwg");
  return writeLogCube(await bakeLogLut(p, null, chart.space, n), n, look.name, chart.space);
}

export const cubeFileName = (look: KitLook, chart: KitChart) => `Kinora_${look.key}__${chart.key}.cube`;
export const chartFileBase = (chart: KitChart) => `chart__${chart.key}`;
export const refFileBase = (look: KitLook, chart: KitChart) => `expected__${look.key}__${chart.key}`;

type M3 = number[][];
function inv3(m: M3): M3 {
  const [a, b, c] = m[0], [d, e, f] = m[1], [g, h, i] = m[2];
  const A = e * i - f * h, B = -(d * i - f * g), C = d * h - e * g, det = a * A + b * B + c * C;
  return [[A, -(b * i - c * h), b * f - c * e], [B, a * i - c * g, -(a * f - c * d)], [C, -(a * h - b * g), a * e - b * d]].map(r => r.map(v => v / det));
}

/** One Rec.709 chart colour as the camera log space would record the same scene light. */
export function encodeColour(c: RGB, space: LogSpace | null): RGB {
  if (!space) return c;
  const lin = c.map(toLinear);            // display code -> scene light (0.46 code = 0.18 grey)
  const m = inv3(space.toRec709);        // Rec.709 light -> camera gamut light
  return [0, 1, 2].map(i => {
    const v = m[i][0] * lin[0] + m[i][1] * lin[1] + m[i][2] * lin[2];
    return Math.min(1, Math.max(0, space.encode(Math.max(0, v))));
  }) as RGB;
}

export function encodeImage(img: Img, space: LogSpace | null): Img {
  if (!space) return img;
  const out = new Float32Array(img.d.length), memo = new Map<string, RGB>();
  for (let i = 0; i < img.d.length; i += 3) {
    const k = `${img.d[i]},${img.d[i + 1]},${img.d[i + 2]}`;
    let v = memo.get(k); if (!v) { v = encodeColour([img.d[i], img.d[i + 1], img.d[i + 2]], space); memo.set(k, v); }
    out[i] = v[0]; out[i + 1] = v[1]; out[i + 2] = v[2];
  }
  return { w: img.w, h: img.h, d: out };
}

export const parseCube = (text: string): Lut3D => readCube(text).lut;
export const applyCube = (lut: Lut3D, c: RGB, interp: Interp = "tetrahedral"): RGB => { const v = applyLut(lut, c, interp); return [v[0], v[1], v[2]]; };

export function applyCubeImage(img: Img, lut: Lut3D): Img {
  const out = new Float32Array(img.d.length), memo = new Map<string, RGB>();
  for (let i = 0; i < img.d.length; i += 3) {
    const k = `${img.d[i]},${img.d[i + 1]},${img.d[i + 2]}`;
    let v = memo.get(k); if (!v) { v = applyCube(lut, [img.d[i], img.d[i + 1], img.d[i + 2]]); memo.set(k, v); }
    out[i] = v[0]; out[i + 1] = v[1]; out[i + 2] = v[2];
  }
  return { w: img.w, h: img.h, d: out };
}

// ------------------------------------------------------------------ image I/O

function toU16(img: Img): Uint16Array {
  const u = new Uint16Array(img.d.length);
  for (let i = 0; i < u.length; i++) u[i] = Math.round(Math.min(1, Math.max(0, img.d[i])) * 65535);
  return u;
}

export async function writeImage(img: Img, file: string, fmt: "png16" | "tiff16" | "png8" | "jpg") {
  const raw = { raw: { width: img.w, height: img.h, channels: 3 as const } };
  if (fmt === "png16" || fmt === "tiff16") {
    const s = sharp(toU16(img), raw).toColourspace("rgb16");
    await (fmt === "png16" ? s.png({ compressionLevel: 9 }) : s.tiff({ compression: "deflate", predictor: "horizontal" })).toFile(file);
    return;
  }
  const b = Buffer.alloc(img.d.length);
  for (let i = 0; i < b.length; i++) b[i] = Math.round(Math.min(1, Math.max(0, img.d[i])) * 255);
  const s = sharp(b, raw);
  await (fmt === "png8" ? s.png({ compressionLevel: 9 }) : s.jpeg({ quality: 92 })).toFile(file);
}

export interface ReadInfo { colourNote: string; bits: number; source: string }

const execp = promisify(execFile);
const VIDEO = /\.(mp4|mov|m4v|mkv|webm)$/i;

/** ffmpeg from the repo's ffmpeg-static dependency (falls back to one on PATH). */
export function ffmpegPath(): string {
  try { const p = createRequire(import.meta.url)("ffmpeg-static") as string | null; if (p) return p; } catch { /* not installed */ }
  return "ffmpeg";
}

/**
 * Read a still (PNG, TIFF, JPEG, HEIC where supported) or the middle frame of a
 * video as 0..1 code values. Pixels are taken as stored (no colour management),
 * except Display P3 images (iPhone), which are converted to sRGB first.
 */
export async function readImage(file: string, tmpDir: string): Promise<{ img: Img; info: ReadInfo }> {
  let path = file, source = "still";
  if (VIDEO.test(file)) {
    const ff = ffmpegPath();
    let dur = 0;
    try { await execp(ff, ["-i", file]); } catch (e) { const m = String((e as { stderr?: string }).stderr ?? "").match(/Duration: (\d+):(\d+):([\d.]+)/); if (m) dur = +m[1] * 3600 + +m[2] * 60 + +m[3]; }
    path = `${tmpDir}/frame-${Date.now()}.png`;
    await fs.mkdir(tmpDir, { recursive: true });
    // Decode with the Rec.709 matrix (CapCut/Resolve tag their exports as Rec.709; untagged files would otherwise get the older Rec.601 one)
    await execp(ff, ["-v", "error", "-y", "-ss", String(Math.max(0, dur / 2)), "-i", file, "-frames:v", "1",
      "-vf", "scale=in_color_matrix=bt709:out_color_matrix=bt709:in_range=auto:out_range=pc,format=rgb48le", path]);
    source = `video frame at ${(dur / 2).toFixed(1)} s`;
  }
  const meta = await sharp(path).metadata();
  let profile = "";
  if (meta.icc) { const buf = meta.icc; const m = buf.toString("latin1").replace(/\0/g, "").match(/(Display P3|P3|sRGB|Rec\.? ?709|ITU-R BT\.?709|Rec\.? ?2020|Adobe RGB|Generic RGB)/i); profile = m ? m[0].replace(/[^\x20-\x7e]/g, "").trim() : "embedded profile"; }
  // Wide-gamut tags (iPhone's Display P3 and similar) are converted to sRGB; sRGB/Rec.709 or no tag: values as stored
  const isP3 = /p3|2020|adobe/i.test(profile);
  const s = isP3 ? sharp(path).toColourspace("rgb16") : sharp(path, { ignoreIcc: true }).toColourspace("rgb16");
  const { data, info } = await s.removeAlpha().raw({ depth: "ushort" }).toBuffer({ resolveWithObject: true });
  const u = new Uint16Array(data.buffer, data.byteOffset, data.length / 2), d = new Float32Array(u.length);
  for (let i = 0; i < u.length; i++) d[i] = u[i] / 65535;
  const bits = meta.depth === "ushort" ? 16 : 8;
  const colourNote = isP3 ? `tagged ${profile}: converted to sRGB before measuring` : profile ? `tagged "${profile}": pixel values used as stored` : "no colour profile: pixel values used as stored";
  return { img: { w: info.width, h: info.height, d }, info: { colourNote, bits, source } };
}
