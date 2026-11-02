/**
 * Chroma Lab pipeline
 *
 * Everything that changes color is baked into one 3D LUT on the CPU, so the
 * same transform drives the live preview (GPU), the exported .cube/.3dl/HALD
 * files and every editing app that loads them. Texture (grain, halation) and
 * crop are spatial, so they live in the shader and photo export only.
 */

export type Vec3 = [number, number, number];

export interface LabParams {
  exposure: number;    // stops, -2..2
  contrast: number;    // -1..1
  highlights: number;  // -1..1
  shadows: number;     // -1..1
  temperature: number; // -1..1 (cool..warm)
  tint: number;        // -1..1 (green..magenta)
  saturation: number;  // -1..1
  look: string;        // id from LOOKS, or "custom"
  lookStrength: number; // 0..1
  grain: number;       // 0..1
  grainSize: number;   // 0.5..3
  halation: number;    // 0..1
  halationRadius: number; // 0.2..1
  aspect: string;      // id from ASPECTS
}

export const DEFAULT_PARAMS: LabParams = {
  exposure: 0, contrast: 0, highlights: 0, shadows: 0,
  temperature: 0, tint: 0, saturation: 0,
  look: "neutral", lookStrength: 1,
  grain: 0, grainSize: 1, halation: 0, halationRadius: 0.5,
  aspect: "original",
};

// ---------- transfer helpers ----------
export const toLinear = (c: number) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
export const toSrgb = (c: number) => {
  const v = Math.min(1, Math.max(0, c));
  return v <= 0.0031308 ? 12.92 * v : 1.055 * Math.pow(v, 1 / 2.4) - 0.055;
};
const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const smooth = (e0: number, e1: number, x: number) => {
  const t = clamp01((x - e0) / (e1 - e0));
  return t * t * (3 - 2 * t);
};
const luma = (r: number, g: number, b: number) => 0.2126 * r + 0.7152 * g + 0.0722 * b;

// ---------- looks (display-referred, sRGB in -> sRGB out) ----------
export interface Look { id: string; name: string; note: string; fn: (c: Vec3) => Vec3 }

function splitTone(c: Vec3, shadow: Vec3, highlight: Vec3, amt: number): Vec3 {
  const l = luma(c[0], c[1], c[2]);
  const ws = (1 - smooth(0.0, 0.55, l)) * amt, wh = smooth(0.45, 1.0, l) * amt;
  return [0, 1, 2].map(i => clamp01(c[i] + (shadow[i] - 0.5) * ws + (highlight[i] - 0.5) * wh)) as Vec3;
}
function sat(c: Vec3, s: number): Vec3 {
  const l = luma(c[0], c[1], c[2]);
  return [mix(l, c[0], s), mix(l, c[1], s), mix(l, c[2], s)].map(clamp01) as Vec3;
}
function sCurve(c: Vec3, k: number, lift = 0, roll = 1): Vec3 {
  return c.map(v => {
    const s = v + k * (v - 0.5) * (1 - Math.abs(2 * v - 1));
    return clamp01(lift + s * (roll - lift));
  }) as Vec3;
}

export const LOOKS: Look[] = [
  { id: "neutral", name: "Neutral", note: "No look. Pure correction.", fn: c => c },
  { id: "golden", name: "Golden Hour", note: "Warm highlights, soft teal shadows.",
    fn: c => sCurve(splitTone(c, [0.42, 0.52, 0.56], [0.62, 0.54, 0.42], 0.35), 0.25, 0.02, 0.98) },
  { id: "slide", name: "Slide 64", note: "Dense, saturated reversal-film feel.",
    fn: c => sat(sCurve([c[0] * 1.03, c[1], c[2] * 0.95] as Vec3, 0.55), 1.3) },
  { id: "pastel", name: "Pastel Print", note: "Lifted blacks, gentle contrast, airy color.",
    fn: c => sat(sCurve(splitTone(c, [0.5, 0.52, 0.56], [0.56, 0.52, 0.5], 0.2), -0.2, 0.08, 0.95), 0.85) },
  { id: "bleach", name: "Bleach Bypass", note: "Silver-retained grit: low color, hard contrast.",
    fn: c => sCurve(sat(c, 0.45), 0.6, 0.0, 0.97) },
  { id: "teal", name: "Teal & Amber", note: "The blockbuster split.",
    fn: c => sat(splitTone(c, [0.36, 0.52, 0.58], [0.66, 0.54, 0.38], 0.5), 1.08) },
  { id: "night", name: "Night City", note: "Cool greens, sodium-orange highlights.",
    fn: c => sCurve(splitTone(c, [0.4, 0.55, 0.52], [0.64, 0.5, 0.36], 0.4), 0.35, 0.01, 0.96) },
  { id: "noir", name: "Noir", note: "Black and white with deep blacks.",
    fn: c => { const l = luma(c[0], c[1], c[2]); return sCurve([l, l, l], 0.7, 0.0, 0.99); } },
];

// ---------- custom .cube import ----------
export interface CustomLut { size: number; data: Float32Array; title: string }

export function parseCube(text: string, title = "Imported LUT"): CustomLut {
  let size = 0; const vals: number[] = [];
  let min: Vec3 = [0, 0, 0], max: Vec3 = [1, 1, 1];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const [key, ...rest] = line.split(/\s+/);
    if (key === "LUT_3D_SIZE") size = parseInt(rest[0], 10);
    else if (key === "LUT_1D_SIZE") throw new Error("1D LUTs aren't supported. Use a 3D .cube file.");
    else if (key === "DOMAIN_MIN") min = rest.map(Number) as Vec3;
    else if (key === "DOMAIN_MAX") max = rest.map(Number) as Vec3;
    else if (key === "TITLE") title = rest.join(" ").replace(/"/g, "") || title;
    else if (/^[-\d.]/.test(key)) vals.push(Number(key), Number(rest[0]), Number(rest[1]));
  }
  if (size < 2 || vals.length !== size ** 3 * 3) throw new Error("That file isn't a valid 3D .cube LUT.");
  if (min.some(v => v !== 0) || max.some(v => v !== 1)) throw new Error("Only 0–1 domain .cube files are supported.");
  return { size, data: new Float32Array(vals), title };
}

function sampleCustom(lut: CustomLut, c: Vec3): Vec3 {
  const n = lut.size, d = lut.data, m = n - 1;
  const f = c.map(v => clamp01(v) * m);
  const i0 = f.map(v => Math.min(m - 1, Math.floor(v)));
  const t = f.map((v, k) => v - i0[k]);
  const at = (r: number, g: number, b: number, ch: number) => d[((b * n + g) * n + r) * 3 + ch];
  const out: Vec3 = [0, 0, 0];
  for (let ch = 0; ch < 3; ch++) {
    const [r, g, b] = i0, [tr, tg, tb] = t;
    const c00 = mix(at(r, g, b, ch), at(r + 1, g, b, ch), tr), c10 = mix(at(r, g + 1, b, ch), at(r + 1, g + 1, b, ch), tr);
    const c01 = mix(at(r, g, b + 1, ch), at(r + 1, g, b + 1, ch), tr), c11 = mix(at(r, g + 1, b + 1, ch), at(r + 1, g + 1, b + 1, ch), tr);
    out[ch] = mix(mix(c00, c10, tg), mix(c01, c11, tg), tb);
  }
  return out;
}

// ---------- the color transform ----------
export function transform(c: Vec3, p: LabParams, custom: CustomLut | null): Vec3 {
  // Scene stage (linear light): exposure and white balance
  let r = toLinear(c[0]), g = toLinear(c[1]), b = toLinear(c[2]);
  const ev = Math.pow(2, p.exposure);
  const wr = 1 + 0.18 * p.temperature + 0.04 * p.tint, wg = 1 - 0.08 * p.tint, wb = 1 - 0.18 * p.temperature + 0.04 * p.tint;
  r *= ev * wr; g *= ev * wg; b *= ev * wb;

  // Highlight shoulder so exposure pushes roll off instead of clipping hard
  const shoulder = (v: number) => (v <= 0.8 ? v : 0.8 + 0.2 * (1 - Math.exp(-(v - 0.8) / 0.2)));
  let o: Vec3 = [toSrgb(shoulder(r)), toSrgb(shoulder(g)), toSrgb(shoulder(b))];

  // Tone stage (display-referred)
  const l = luma(o[0], o[1], o[2]);
  const hiMask = smooth(0.45, 1.0, l), shMask = 1 - smooth(0.0, 0.55, l);
  const toneShift = 0.25 * (p.highlights * hiMask + p.shadows * shMask);
  o = o.map(v => clamp01(v + toneShift)) as Vec3;
  if (p.contrast !== 0) o = sCurve(o, p.contrast * 0.8);

  // Look stage
  const graded = p.look === "custom" && custom ? sampleCustom(custom, o)
    : (LOOKS.find(x => x.id === p.look) ?? LOOKS[0]).fn(o);
  o = [0, 1, 2].map(i => mix(o[i], graded[i], p.lookStrength)) as Vec3;

  // Saturation last, so it trims the look as well
  if (p.saturation !== 0) o = sat(o, 1 + p.saturation);
  return o;
}

/** Bake the full color transform into an RGB float LUT (red index fastest, .cube order). */
export function bakeLut(p: LabParams, custom: CustomLut | null, size = 33): Float32Array {
  const out = new Float32Array(size ** 3 * 3), s = 1 / (size - 1);
  let i = 0;
  for (let b = 0; b < size; b++) for (let g = 0; g < size; g++) for (let r = 0; r < size; r++) {
    const v = transform([r * s, g * s, b * s], p, custom);
    out[i++] = v[0]; out[i++] = v[1]; out[i++] = v[2];
  }
  return out;
}

// ---------- devices: how the same file reads on different screens ----------
export interface DeviceProfile {
  id: string; name: string; frame: "none" | "phone" | "laptop" | "tv" | "paper";
  note: string;
  gamma: number;   // >1 darkens mids (viewed gamma vs. sRGB)
  black: number;   // black-level lift (0 = perfect black)
  white: number;   // peak white as fraction of full
  sat: number;     // gamut/saturation multiplier
  wb: Vec3;        // white-point tint multiplier
}

export const DEVICES: DeviceProfile[] = [
  { id: "screen", name: "This screen", frame: "none", note: "No emulation.", gamma: 1, black: 0, white: 1, sat: 1, wb: [1, 1, 1] },
  { id: "iphone", name: "iPhone (OLED)", frame: "phone", note: "Color-managed, deep blacks, slightly warm with True Tone on.", gamma: 1, black: 0, white: 1, sat: 1.02, wb: [1.0, 0.99, 0.95] },
  { id: "android-vivid", name: "Android, Vivid mode", frame: "phone", note: "Unmanaged wide gamut stretches sRGB: oversaturated, cool white.", gamma: 1.02, black: 0, white: 1, sat: 1.28, wb: [0.96, 0.99, 1.05] },
  { id: "android-lcd", name: "Budget Android (LCD)", frame: "phone", note: "Lifted blacks, flatter mids, cool white.", gamma: 0.9, black: 0.05, white: 0.95, sat: 0.92, wb: [0.95, 0.99, 1.06] },
  { id: "macbook", name: "MacBook (P3)", frame: "laptop", note: "Close to reference. Bright and color-managed.", gamma: 1, black: 0.01, white: 1, sat: 1.0, wb: [1, 1, 1] },
  { id: "windows", name: "Windows laptop (TN)", frame: "laptop", note: "Washed blacks, weak color, blue-ish white.", gamma: 0.88, black: 0.07, white: 0.93, sat: 0.82, wb: [0.95, 0.98, 1.07] },
  { id: "tv", name: "TV, dim room (BT.1886)", frame: "tv", note: "Gamma 2.4 viewing: darker midtones and richer shadows.", gamma: 1.09, black: 0, white: 1, sat: 1.04, wb: [1, 1, 1] },
  { id: "night", name: "Night Shift / eye comfort", frame: "phone", note: "Warm screen filter many people browse with at night.", gamma: 1, black: 0, white: 0.95, sat: 0.95, wb: [1.0, 0.86, 0.62] },
  { id: "print", name: "Matte print", frame: "paper", note: "Paper white and ink black: compressed contrast, softer color.", gamma: 1.05, black: 0.09, white: 0.93, sat: 0.86, wb: [1.0, 0.99, 0.96] },
];

// ---------- crop ----------
export const ASPECTS: { id: string; name: string; ratio: number | null }[] = [
  { id: "original", name: "Original", ratio: null },
  { id: "1:1", name: "1:1", ratio: 1 },
  { id: "4:5", name: "4:5", ratio: 4 / 5 },
  { id: "9:16", name: "9:16", ratio: 9 / 16 },
  { id: "16:9", name: "16:9", ratio: 16 / 9 },
  { id: "2.39:1", name: "2.39:1", ratio: 2.39 },
];

// ---------- exporters ----------
export function writeCube(lut: Float32Array, size: number, title: string): string {
  const lines = [`TITLE "${title.replace(/"/g, "'")}"`, "# Made in Chroma Lab", `LUT_3D_SIZE ${size}`, "DOMAIN_MIN 0.0 0.0 0.0", "DOMAIN_MAX 1.0 1.0 1.0"];
  for (let i = 0; i < lut.length; i += 3) lines.push(`${lut[i].toFixed(6)} ${lut[i + 1].toFixed(6)} ${lut[i + 2].toFixed(6)}`);
  return lines.join("\n") + "\n";
}

/** Autodesk .3dl: 10-bit input shaper, 12-bit output, 17 points, blue varies fastest. */
export function write3dl(p: LabParams, custom: CustomLut | null): string {
  const n = 17, s = 1 / (n - 1);
  const lines = ["# Made in Chroma Lab", Array.from({ length: n }, (_, i) => Math.round(i * 1023 / (n - 1))).join(" ")];
  for (let r = 0; r < n; r++) for (let g = 0; g < n; g++) for (let b = 0; b < n; b++) {
    const v = transform([r * s, g * s, b * s], p, custom);
    lines.push(v.map(x => Math.round(clamp01(x) * 4095)).join(" "));
  }
  return lines.join("\n") + "\n";
}

/** Level-8 HALD CLUT (512×512): the identity image run through the transform. */
export function haldClut(p: LabParams, custom: CustomLut | null): ImageData {
  const level = 8, cube = level * level, size = level * level * level; // 64 steps per channel, 512px
  const img = new ImageData(size, size);
  let i = 0;
  for (let b = 0; b < cube; b++) for (let g = 0; g < cube; g++) for (let r = 0; r < cube; r++) {
    const v = transform([r / (cube - 1), g / (cube - 1), b / (cube - 1)], p, custom);
    img.data[i++] = v[0] * 255 + 0.5; img.data[i++] = v[1] * 255 + 0.5; img.data[i++] = v[2] * 255 + 0.5; img.data[i++] = 255;
  }
  return img;
}

export interface ExportTarget {
  id: "cube" | "cube65" | "3dl" | "hald" | "photo" | "video";
  label: string; ext: string; apps: string;
}

export const EXPORT_TARGETS: ExportTarget[] = [
  { id: "cube", label: "Cube LUT (33)", ext: "cube", apps: "DaVinci Resolve, Premiere Pro, After Effects, Final Cut Pro, CapCut, LumaFusion, VN, Photoshop, Affinity, OBS" },
  { id: "cube65", label: "Cube LUT (65, mastering)", ext: "cube", apps: "Resolve and Premiere finishing, where the extra precision shows" },
  { id: "3dl", label: "3DL LUT", ext: "3dl", apps: "Nuke, Flame, Lustre, Baselight" },
  { id: "hald", label: "HALD CLUT image", ext: "png", apps: "darktable, RawTherapee, GIMP / G'MIC, ImageMagick, Affinity" },
  { id: "photo", label: "Finished photo (JPEG)", ext: "jpg", apps: "Instagram, TikTok, messages: includes grain, halation and crop" },
  { id: "video", label: "Finished video", ext: "mp4", apps: "Instagram Reels, TikTok, YouTube Shorts: graded, with grain, halation, crop and audio" },
];
