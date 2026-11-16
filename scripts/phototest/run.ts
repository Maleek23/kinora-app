/**
 * Photo test: run a set of photos (any kind, RAW included) through a spread of
 * Kinora looks with the real engine, check every render, and write a contact
 * sheet per photo plus an HTML report.
 *
 *   npm run test:photos                         # the built-in sample categories
 *   npm run test:photos -- --dir ~/Pictures/test   # also every JPEG/PNG/WebP/TIFF/DNG in a folder
 *
 * Checks per render (colour pipeline, as baked into the 33-point LUT), against the
 * photo's neutral development (what Develop shows as RAW · Original):
 *  - no NaN or out-of-range values (hard failure);
 *  - the look doesn't clip more than 8% more of the frame to white, or crush
 *    more than 8% more to black, than the source already does (warning);
 *  - black & white looks leave no colour (mean chroma under 0.02) (warning);
 *  - mean brightness moves by less than 0.22 (warning: a look shouldn't
 *    re-expose the shot by stops).
 * Photos never leave this machine; the report is written to .tmp/phototest/.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";
import { DEFAULT_PARAMS, LOOKS, bakeLut, sampleCustom, type LabParams } from "../../client/src/lib/lab/pipeline";
import { decodeDng } from "../../client/src/lib/lab/dng";

const ROOT = path.resolve(import.meta.dirname, "../..");
const OUT = path.join(ROOT, ".tmp/phototest");
const EDGE = 640; // analysis size (long edge)
const THUMB = 300;

/** Ten kinds of photo from Kinora's own samples (four were shot RAW and developed neutrally). */
const BUILTIN: { file: string; category: string; note: string }[] = [
  { file: "client/public/media/landing/raw-dunes-before-1280.webp", category: "Landscape, evening sky", note: "RAW, Ricoh GR III" },
  { file: "client/public/media/landing/raw-drone-before-1280.webp", category: "Aerial / drone", note: "RAW, DJI" },
  { file: "client/public/media/landing/raw-tallinn-before-1280.webp", category: "City and architecture", note: "RAW, Hasselblad" },
  { file: "client/public/media/landing/raw-cellar-before-1280.webp", category: "Low-light interior", note: "RAW, phone" },
  { file: "client/public/media/landing/src-closeup-1280.webp", category: "Portrait close-up (skin)", note: "4K film still" },
  { file: "client/public/media/landing/src-trio-1280.webp", category: "Group indoors, tungsten", note: "4K film still" },
  { file: "client/public/media/landing/src-canal-1280.webp", category: "Street, daylight", note: "4K film still" },
  { file: "client/public/media/landing/src-lamp-1280.webp", category: "Night practical light", note: "4K film still" },
  { file: "client/public/media/landing/src-bridge-1280.webp", category: "High-contrast daylight", note: "4K film still" },
  { file: "client/public/media/reference/before.png", category: "Harsh industrial light (welding)", note: "phone-style PNG" },
];

/** A spread of looks: house look, cine, portrait, slide, instant, B&W, and styles. */
const LOOK_IDS = ["kinora-k1", "film-500t", "film-p400", "film-v50", "film-inst", "film-m400", "style-teal-orange", "style-golden-hour", "style-lith"];
/** Neutral black & white looks (toned ones like Lith Print are meant to carry colour). */
const BW = new Set(["film-m400", "film-m250"]);

interface Img { name: string; category: string; note: string; w: number; h: number; rgb: Float32Array; params: Partial<LabParams> }
interface Result { look: string; nan: number; clipAdd: number; crushAdd: number; chroma: number; dLuma: number; flags: string[] }

const exts = /\.(jpe?g|png|webp|tiff?|dng)$/i;

async function load(file: string, category: string, note: string): Promise<Img> {
  const name = path.basename(file);
  if (/\.dng$/i.test(file)) {
    const raw = await decodeDng(new Blob([fs.readFileSync(file)]), 30_000_000, { demosaic: "half" });
    const { data, info } = await sharp(Buffer.from(raw.rgba.buffer), { raw: { width: raw.width, height: raw.height, channels: 4 } })
      .resize(EDGE, EDGE, { fit: "inside" }).removeAlpha().raw().toBuffer({ resolveWithObject: true });
    // As Develop opens a RAW: no phone unbake, the highlight headroom restored by sourceGain
    return { name, category, note: note || "DNG", w: info.width, h: info.height, rgb: toFloat(data), params: { unbake: 0, sourceGain: raw.gain } };
  }
  const { data, info } = await sharp(file).rotate().resize(EDGE, EDGE, { fit: "inside" }).removeAlpha().toColourspace("srgb").raw().toBuffer({ resolveWithObject: true });
  // As Develop imports: phone JPEG/HEIC get half the phone processing eased back
  const unbake = /\.jpe?g$/i.test(file) ? 0.5 : 0;
  return { name, category, note, w: info.width, h: info.height, rgb: toFloat(data), params: { unbake } };
}

const toFloat = (b: Buffer) => { const f = new Float32Array(b.length); for (let i = 0; i < b.length; i++) f[i] = b[i] / 255; return f; };
const luma = (r: number, g: number, b: number) => 0.2126 * r + 0.7152 * g + 0.0722 * b;

function stats(rgb: Float32Array) {
  let clip = 0, crush = 0, sumL = 0, sumC = 0, nan = 0;
  const n = rgb.length / 3;
  for (let i = 0; i < rgb.length; i += 3) {
    const r = rgb[i], g = rgb[i + 1], b = rgb[i + 2];
    if (!Number.isFinite(r) || !Number.isFinite(g) || !Number.isFinite(b) || r < -0.001 || g < -0.001 || b < -0.001 || r > 1.001 || g > 1.001 || b > 1.001) nan++;
    if (r >= 0.995 && g >= 0.995 && b >= 0.995) clip++;
    if (r <= 0.005 && g <= 0.005 && b <= 0.005) crush++;
    sumL += luma(r, g, b);
    sumC += Math.max(r, g, b) - Math.min(r, g, b);
  }
  return { clip: clip / n, crush: crush / n, luma: sumL / n, chroma: sumC / n, nan };
}

function apply(img: Img, look: string): Float32Array {
  const params = { ...DEFAULT_PARAMS, ...img.params, look } as LabParams;
  const lut = { size: 33, data: bakeLut(params, null, 33), title: look };
  const out = new Float32Array(img.rgb.length);
  for (let i = 0; i < img.rgb.length; i += 3) {
    const v = sampleCustom(lut, [img.rgb[i], img.rgb[i + 1], img.rgb[i + 2]]);
    out[i] = v[0]; out[i + 1] = v[1]; out[i + 2] = v[2];
  }
  return out;
}

async function thumb(rgb: Float32Array, w: number, h: number, label: string, bad: boolean): Promise<Buffer> {
  const b = Buffer.alloc(rgb.length);
  for (let i = 0; i < rgb.length; i++) b[i] = Math.max(0, Math.min(255, Math.round((Number.isFinite(rgb[i]) ? rgb[i] : 1) * 255)));
  const tw = THUMB, th = Math.round((THUMB * h) / w);
  const svg = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${tw}" height="${th}"><rect x="0" y="${th - 24}" width="${tw}" height="24" fill="${bad ? "#8a1d10" : "#000"}" opacity=".72"/><text x="8" y="${th - 8}" font-family="Helvetica, Arial" font-size="13" fill="#FFB36B">${label.replace(/&/g, "&amp;")}</text></svg>`);
  return sharp(b, { raw: { width: w, height: h, channels: 3 } }).resize(tw, th).composite([{ input: svg }]).jpeg({ quality: 82 }).toBuffer();
}

async function main() {
  const args = process.argv.slice(2);
  const di = args.indexOf("--dir");
  const extra = di >= 0 ? args[di + 1].replace(/^~/, os.homedir()) : null;
  const inputs = BUILTIN.map((b) => ({ ...b, file: path.join(ROOT, b.file) }));
  if (extra) for (const f of fs.readdirSync(extra).filter((f) => exts.test(f)).sort()) inputs.push({ file: path.join(extra, f), category: /\.dng$/i.test(f) ? `RAW · ${f.split("__")[0].replace(/_/g, " ")}` : "Your photo", note: f });

  const looks = LOOK_IDS.filter((id) => LOOKS.some((l) => l.id === id));
  fs.mkdirSync(OUT, { recursive: true });
  const report: { img: Img; base: ReturnType<typeof stats>; results: Result[]; sheet: string }[] = [];
  let hard = 0, warn = 0;
  const t0 = Date.now();

  for (const inp of inputs) {
    let img: Img;
    try { img = await load(inp.file, inp.category, inp.note); }
    catch (e) { console.log(`SKIP  ${path.basename(inp.file)}: ${(e as Error).message}`); continue; }
    // The baseline is the photo's neutral development, as Develop shows "RAW · Original": for a RAW
    // that restores its exposure (the stored pixels keep highlight headroom, so they look dark).
    const neutral = apply(img, "neutral");
    const base = stats(neutral);
    const tiles: Buffer[] = [await thumb(neutral, img.w, img.h, "Original (neutral)", false)];
    const results: Result[] = [];
    for (const look of looks) {
      const out = apply(img, look), s = stats(out);
      const r: Result = { look, nan: s.nan, clipAdd: s.clip - base.clip, crushAdd: s.crush - base.crush, chroma: s.chroma, dLuma: s.luma - base.luma, flags: [] };
      if (r.nan) { r.flags.push(`${r.nan} bad values`); hard++; }
      if (r.clipAdd > 0.08) r.flags.push(`+${(r.clipAdd * 100).toFixed(1)}% clipped`);
      if (r.crushAdd > 0.08) r.flags.push(`+${(r.crushAdd * 100).toFixed(1)}% crushed`);
      if (BW.has(look) && r.chroma > 0.02) r.flags.push(`colour left in B&W (${r.chroma.toFixed(3)})`);
      if (Math.abs(r.dLuma) > 0.22) r.flags.push(`brightness ${r.dLuma > 0 ? "+" : ""}${r.dLuma.toFixed(2)}`);
      warn += r.flags.filter((f) => !/bad values/.test(f)).length;
      results.push(r);
      tiles.push(await thumb(out, img.w, img.h, LOOKS.find((l) => l.id === look)!.name, r.flags.length > 0));
    }
    // Contact sheet: 5 across
    const th = Math.round((THUMB * img.h) / img.w), cols = 5, rows = Math.ceil(tiles.length / cols), gap = 6;
    const sheetName = `${String(report.length + 1).padStart(2, "0")}-${img.name.replace(/\.[^.]+$/, "")}.jpg`;
    await sharp({ create: { width: cols * THUMB + (cols + 1) * gap, height: rows * th + (rows + 1) * gap, channels: 3, background: "#1B120C" } })
      .composite(tiles.map((t, k) => ({ input: t, left: gap + (k % cols) * (THUMB + gap), top: gap + Math.floor(k / cols) * (th + gap) })))
      .jpeg({ quality: 84 }).toFile(path.join(OUT, sheetName));
    report.push({ img, base, results, sheet: sheetName });
    const flagged = results.filter((r) => r.flags.length);
    console.log(`${flagged.length ? "WARN" : "OK  "}  ${img.category.padEnd(34)} ${looks.length} looks${flagged.length ? `: ${flagged.map((r) => `${r.look} (${r.flags.join(", ")})`).join("; ")}` : ""}`);
  }

  const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");
  const html = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Kinora photo test</title>
<style>body{margin:0;padding:20px;background:#13100E;color:#F6EFE7;font:14px/1.5 -apple-system,Inter,sans-serif}h1{font:400 34px Georgia,serif}h2{font:400 22px Georgia,serif;margin:28px 0 6px}
img{width:100%;max-width:1560px;border-radius:8px}table{border-collapse:collapse;font-size:12px;margin:8px 0;width:100%;max-width:1560px}td,th{padding:4px 6px;border-top:1px solid #3a322b;text-align:left}th{color:#a39a91}.w{color:#FF8A6B}.ok{color:#8fd18f}.lcd{background:#17110D;color:#FFB36B;padding:2px 6px;border-radius:5px;font-family:monospace}</style>
<h1>Kinora photo test</h1><p>${report.length} photos × ${looks.length} looks, rendered by Kinora's engine (colour pipeline, 33-point LUT). <span class="lcd">${hard} failures · ${warn} warnings</span> · ${new Date().toISOString().slice(0, 16).replace("T", " ")} · ${((Date.now() - t0) / 1000).toFixed(1)} s</p>
<p>Warnings are for a person to judge: a look may clip or darken on purpose (e.g. Lith Print). Failures (bad values) are bugs.</p>
${report.map((r, i) => `<h2>${i + 1}. ${esc(r.img.category)}</h2><p>${esc(r.img.note)} · ${esc(r.img.name)} · source: ${(r.base.clip * 100).toFixed(1)}% clipped, ${(r.base.crush * 100).toFixed(1)}% crushed, brightness ${r.base.luma.toFixed(2)}</p><img src="${r.sheet}" alt="${esc(r.img.category)} through ${looks.length} looks">
<table><tr><th>Look</th><th>Δ clipped</th><th>Δ crushed</th><th>Δ brightness</th><th>Chroma</th><th>Result</th></tr>${r.results.map((x) => `<tr><td>${esc(LOOKS.find((l) => l.id === x.look)!.name)}</td><td>${(x.clipAdd * 100).toFixed(1)}%</td><td>${(x.crushAdd * 100).toFixed(1)}%</td><td>${x.dLuma >= 0 ? "+" : ""}${x.dLuma.toFixed(2)}</td><td>${x.chroma.toFixed(3)}</td><td class="${x.flags.length ? "w" : "ok"}">${x.flags.length ? esc(x.flags.join("; ")) : "OK"}</td></tr>`).join("")}</table>`).join("\n")}`;
  fs.writeFileSync(path.join(OUT, "report.html"), html);
  fs.writeFileSync(path.join(OUT, "summary.json"), JSON.stringify(report.map((r) => ({ category: r.img.category, file: r.img.name, results: r.results })), null, 2));
  console.log(`\n${report.length} photos × ${looks.length} looks: ${hard} failures, ${warn} warnings. Report: ${path.relative(ROOT, path.join(OUT, "report.html"))}`);
  if (hard) process.exit(1);
}

main().catch((e) => { console.error(e); process.exit(1); });
