/**
 * Score a Kinora film stock against real film: phone/DJI shots paired with
 * scans of the same scenes on a real roll (see docs/VALIDATION.md, "Film pairs").
 *
 *   npx tsx scripts/score-film-pairs.ts <folder of pairs> [--look <Kinora look id>] [--no-exposure-match]
 *
 * File names (the shooting guide's convention):
 *   <stock>_<scene>_<frame>_<source>.<jpg|png|tif>
 *   stock  : portra400, cinestill800t, ... (decides the Kinora look; override with --look)
 *   scene  : S01, S02, ...
 *   frame  : F01, F02, ... or "chart" for a colour-chart frame CROPPED to the 24 squares
 *   source : film (the lab scan), phone (iPhone), dji (Osmo Action)
 * e.g. portra400_S03_F02_film.tif + portra400_S03_F02_phone.jpg
 *
 * For each pair it renders the phone shot through the Kinora look (as the Lab
 * would: JPEG/HEIC get "Undo phone processing" 50%), matches exposure (film
 * scans are exposed and printed by the lab), lines the shots up and reports:
 *  - chart frames: ΔE00 for each of the 24 squares, Kinora vs film
 *  - scenes: ΔE00 over the parts of the frame that match, plus a look-level
 *    comparison (tone, contrast, saturation, shadow and highlight colour)
 *  - all scene pairs: how well one learned LUT fits them (the Lab's pair learner)
 * It writes side-by-side sheets and same-size Kinora/film crops (ready for the
 * blind vote page) to <folder>/kinora-score/.
 */
import fs from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { DEFAULT_PARAMS, LOOKS, bakeLut, pickLook, sampleCustom, srgbToLab, transform, type LabParams, type Vec3 } from "../client/src/lib/lab/pipeline";
import { alignPair, dropChangedAreas, fitPairsRobust, type PairImages } from "../client/src/lib/lab/pairs";
import { deltaE2000 } from "../packages/color-core/src/index";

/** Real stock -> closest Kinora look. */
export const STOCK_TO_LOOK: Record<string, { look: string; note: string }> = {
  portra400: { look: "film-p400", note: "P-400 Portrait (Kodak Portra 400 scan model)" },
  portra160: { look: "film-p160", note: "P-160 Natural" },
  portra800: { look: "film-p800", note: "P-800 Night Portrait" },
  cinestill800t: { look: "film-500t", note: "N-500T Night Cine (Vision3 500T on print; CineStill is the same emulsion without rem-jet, scanned)" },
  cinestill50d: { look: "film-50d", note: "N-50D Fine Day" },
  gold200: { look: "film-g200", note: "G-200 Golden" },
  ultramax400: { look: "film-u400", note: "U-400 Everyday" },
  ektar100: { look: "film-e100", note: "E-100 Vivid" },
};

const NAME = /^([a-z0-9-]+)_(s\d+)_([a-z0-9-]+)_(film|phone|dji)\.(jpe?g|png|tiff?)$/i;
const CHECKER_NAMES = ["dark skin", "light skin", "blue sky", "foliage", "blue flower", "bluish green", "orange", "purplish blue", "moderate red", "purple", "yellow green", "orange yellow",
  "blue", "green", "red", "yellow", "magenta", "cyan", "white", "neutral 8", "neutral 6.5", "neutral 5", "neutral 3.5", "black"];

interface Px { data: Uint8ClampedArray; width: number; height: number }
async function load(file: string, edge: number): Promise<Px> {
  const { data, info } = await sharp(file).rotate().resize(edge, edge, { fit: "inside" }).toColourspace("srgb").ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return { data: new Uint8ClampedArray(data.buffer, data.byteOffset, data.length), width: info.width, height: info.height };
}

const lab = (c: Vec3) => { const l = srgbToLab(c); return { l: l[0], a: l[1], b: l[2] }; };
const dE = (x: Vec3, y: Vec3) => deltaE2000(lab(x), lab(y));
const mean = (a: number[]) => a.reduce((s, v) => s + v, 0) / Math.max(1, a.length);
const pct = (a: number[], p: number) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.min(s.length - 1, Math.floor(p * s.length))] : 0; };
const px = (d: Uint8ClampedArray, i: number): Vec3 => [d[i * 4] / 255, d[i * 4 + 1] / 255, d[i * 4 + 2] / 255];

function paramsFor(look: string, file: string, ev = 0): LabParams {
  const unbake = /\.(jpe?g|heic|heif)$/i.test(file) ? 0.5 : 0; // what the Lab does on import
  return { ...DEFAULT_PARAMS, ...pickLook(DEFAULT_PARAMS, look), unbake, exposure: ev } as LabParams;
}

/** Render RGBA pixels through a look (memoised per colour). */
function render(img: Px, p: LabParams): Uint8ClampedArray {
  const out = new Uint8ClampedArray(img.data.length), memo = new Map<number, Vec3>();
  for (let i = 0; i < img.data.length; i += 4) {
    const k = (img.data[i] << 16) | (img.data[i + 1] << 8) | img.data[i + 2];
    let v = memo.get(k); if (!v) { v = transform(px(img.data, i / 4), p, null); memo.set(k, v); }
    out[i] = v[0] * 255 + 0.5; out[i + 1] = v[1] * 255 + 0.5; out[i + 2] = v[2] * 255 + 0.5; out[i + 3] = 255;
  }
  return out;
}

/** Exposure (stops) that makes Kinora's median lightness match the film's on the given pixels. */
function matchExposure(colours: Vec3[], target: number, look: string, file: string): number {
  const medL = (ev: number) => { const p = paramsFor(look, file, ev); return pct(colours.map(c => srgbToLab(transform(c, p, null))[0]), 0.5); };
  let lo = -3, hi = 3;
  for (let it = 0; it < 18; it++) { const m = (lo + hi) / 2; if (medL(m) < target) lo = m; else hi = m; }
  return (lo + hi) / 2;
}

interface LookStats { p5: number; p50: number; p95: number; contrast: number; chroma: number; shadow: [number, number]; high: [number, number] }
function lookStats(cols: Vec3[]): LookStats {
  const L = cols.map(srgbToLab), Ls = L.map(l => l[0]);
  const sh = L.filter(l => l[0] < 30), hi = L.filter(l => l[0] > 70);
  const avg = (s: number[][], k: number) => mean(s.map(l => l[k]));
  return { p5: pct(Ls, 0.05), p50: pct(Ls, 0.5), p95: pct(Ls, 0.95), contrast: pct(Ls, 0.9) - pct(Ls, 0.1),
    chroma: mean(L.map(l => Math.hypot(l[1], l[2]))), shadow: [avg(sh, 1), avg(sh, 2)], high: [avg(hi, 1), avg(hi, 2)] };
}

/** Plain-language differences, Kinora relative to the film. */
function describe(k: LookStats, f: LookStats): string[] {
  const out: string[] = [];
  if (Math.abs(k.p5 - f.p5) > 3) out.push(`blacks are ${k.p5 > f.p5 ? "lighter (more lifted)" : "deeper"} than the film's (L* ${k.p5.toFixed(0)} vs ${f.p5.toFixed(0)})`);
  if (Math.abs(k.p95 - f.p95) > 3) out.push(`highlights are ${k.p95 > f.p95 ? "brighter" : "duller"} than the film's (L* ${k.p95.toFixed(0)} vs ${f.p95.toFixed(0)})`);
  if (Math.abs(k.contrast - f.contrast) > 4) out.push(`${k.contrast > f.contrast ? "more" : "less"} contrast than the film (${k.contrast.toFixed(0)} vs ${f.contrast.toFixed(0)})`);
  const r = k.chroma / Math.max(1e-6, f.chroma);
  if (Math.abs(r - 1) > 0.1) out.push(`${r > 1 ? "more" : "less"} saturated than the film (${Math.round((r - 1) * 100)}%)`);
  const cast = (name: string, a: [number, number], b: [number, number]) => {
    if (!Number.isFinite(a[0]) || !Number.isFinite(b[0])) return;
    const db = a[1] - b[1], da = a[0] - b[0];
    if (Math.hypot(da, db) < 2.5) return;
    const dir = [db > 1.5 ? "warmer" : db < -1.5 ? "cooler" : "", da > 1.5 ? "more magenta" : da < -1.5 ? "greener" : ""].filter(Boolean).join(" and ");
    out.push(`${name} are ${dir} than the film's (Δa* ${da.toFixed(1)}, Δb* ${db.toFixed(1)})`);
  };
  cast("shadows", k.shadow, f.shadow); cast("highlights", k.high, f.high);
  return out;
}

/** 24 squares of a chart cropped to its patches; flips it if the grey row is on top. */
function chartPatches(img: Px): Vec3[] {
  const cells: Vec3[] = [];
  for (let r = 0; r < 4; r++) for (let c = 0; c < 6; c++) {
    const x0 = Math.floor(((c + 0.3) / 6) * img.width), x1 = Math.floor(((c + 0.7) / 6) * img.width);
    const y0 = Math.floor(((r + 0.3) / 4) * img.height), y1 = Math.floor(((r + 0.7) / 4) * img.height);
    const s = [0, 0, 0]; let n = 0;
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { const v = px(img.data, y * img.width + x); s[0] += v[0]; s[1] += v[1]; s[2] += v[2]; n++; }
    cells.push(s.map(v => v / n) as Vec3);
  }
  const rowChroma = (r: number) => mean(cells.slice(r * 6, r * 6 + 6).map(c => { const l = srgbToLab(c); return Math.hypot(l[1], l[2]); }));
  return rowChroma(0) < rowChroma(3) ? [...cells].reverse() : cells;
}

async function sheet(tiles: { data: Uint8ClampedArray; width: number; height: number; label: string }[], file: string) {
  const h = tiles[0].height, parts: { input: Buffer; left: number; top: number }[] = [];
  let x = 0;
  for (const t of tiles) {
    const img = await sharp(Buffer.from(t.data), { raw: { width: t.width, height: t.height, channels: 4 } }).removeAlpha().png().toBuffer();
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${t.width}" height="28"><rect width="100%" height="100%" fill="#111"/><text x="8" y="19" font-family="DejaVu Sans, sans-serif" font-size="14" fill="#eee">${t.label.replace(/&/g, "&amp;")}</text></svg>`;
    parts.push({ input: Buffer.from(svg), left: x, top: 0 }, { input: img, left: x, top: 28 });
    x += t.width + 6;
  }
  await sharp({ create: { width: x - 6, height: h + 28, channels: 3, background: "#111" } }).composite(parts).jpeg({ quality: 88 }).toFile(file);
}

async function main() {
  const args = process.argv.slice(2);
  const dir = args.find((a, i) => !a.startsWith("--") && args[i - 1] !== "--look");
  if (!dir) { console.log("Usage: npx tsx scripts/score-film-pairs.ts <folder of pairs> [--look <Kinora look id>] [--no-exposure-match]"); process.exitCode = 2; return; }
  const forced = args.includes("--look") ? args[args.indexOf("--look") + 1] : undefined;
  if (forced && !LOOKS.some(l => l.id === forced)) throw new Error(`Unknown Kinora look "${forced}"`);
  const expMatch = !args.includes("--no-exposure-match");
  const outDir = path.join(dir, "kinora-score"); await fs.mkdir(path.join(outDir, "for-blind-vote"), { recursive: true });

  // Group files into pairs
  const groups = new Map<string, Record<string, string>>(), skipped: string[] = [];
  for (const f of (await fs.readdir(dir)).sort()) {
    const m = f.match(NAME); if (!m) { if (/\.(jpe?g|png|tiff?|heic)$/i.test(f)) skipped.push(f); continue; }
    const key = `${m[1].toLowerCase()}_${m[2].toUpperCase()}_${m[3].toLowerCase()}`;
    const g = groups.get(key) ?? {}; g[m[4].toLowerCase()] = path.join(dir, f); groups.set(key, g);
  }
  if (skipped.length) console.log(`Skipped (name doesn't follow <stock>_<scene>_<frame>_<film|phone|dji>): ${skipped.join(", ")}\n`);
  const csv = ["pair,source,kind,kinora_look,exposure_match_stops,mean_dE00,median_dE00,p90_dE00,max_dE00,usable_share,differences"];
  const learn: Record<string, PairImages[]> = {};
  const scoreRows: { key: string; src: string; kind: string; mean: number }[] = [];

  for (const [key, g] of groups) {
    if (!g.film) { console.log(`${key}: no film scan, skipped`); continue; }
    const stock = key.split("_")[0], frame = key.split("_")[2];
    const look = forced ?? STOCK_TO_LOOK[stock]?.look;
    if (!look) { console.log(`${key}: unknown stock "${stock}". Add --look <Kinora look id> (e.g. film-p400).`); continue; }
    bakeLut(paramsFor(look, "x.png"), null, 2); // prepares the film simulator tables for this look
    for (const src of ["phone", "dji"].filter(s => g[s])) {
      const file = g[src];
      console.log(`\n=== ${key} (${src}) vs film, Kinora look ${look}${STOCK_TO_LOOK[stock] && !forced ? ` = ${STOCK_TO_LOOK[stock].note}` : ""}`);
      if (frame === "chart" || frame.startsWith("chart")) {
        const before = await load(file, 600), film = await load(g.film, 600);
        const cb = chartPatches(before), cf = chartPatches(film);
        const greys = [19, 20, 21, 22];
        const ev = expMatch ? matchExposure(greys.map(i => cb[i]), pct(greys.map(i => srgbToLab(cf[i])[0]), 0.5), look, file) : 0;
        const p = paramsFor(look, file, ev);
        const ck = cb.map(c => transform(c, p, null) as Vec3);
        const d = ck.map((c, i) => dE(c, cf[i]));
        console.log(`  exposure match: ${ev >= 0 ? "+" : ""}${ev.toFixed(2)} stops`);
        d.forEach((v, i) => console.log(`  ${String(i + 1).padStart(2)} ${CHECKER_NAMES[i].padEnd(14)} ΔE00 ${v.toFixed(1).padStart(5)}`));
        const diffs = describe(lookStats(ck), lookStats(cf));
        console.log(`  CHART: mean ΔE00 ${mean(d).toFixed(1)}, worst ${Math.max(...d).toFixed(1)} (${CHECKER_NAMES[d.indexOf(Math.max(...d))]})`);
        for (const s of diffs) console.log(`   * Kinora's ${s}`);
        csv.push([key, src, "chart", look, ev.toFixed(2), mean(d).toFixed(2), pct(d, 0.5).toFixed(2), pct(d, 0.9).toFixed(2), Math.max(...d).toFixed(2), "1", `"${diffs.join("; ")}"`].join(","));
        scoreRows.push({ key, src, kind: "chart", mean: mean(d) });
        continue;
      }
      // Scene pair: align the film to the phone frame, keep the parts that match
      const before = await load(file, 480), filmFull = await load(g.film, 720);
      const al = alignPair(before, filmFull);
      const pair: PairImages = { name: `${key}_${src}`, before: before.data, after: al.after, width: before.width, height: before.height, mask: al.mask };
      const mask = dropChangedAreas(pair).candidate;
      const idx: number[] = []; for (let i = 0; i < mask.length; i++) if (mask[i]) idx.push(i);
      const usable = idx.length / mask.length;
      const sampleIdx = idx.filter((_, j) => j % Math.max(1, Math.floor(idx.length / 6000)) === 0);
      const filmCols = sampleIdx.map(i => px(al.after, i)), beforeCols = sampleIdx.map(i => px(before.data, i));
      const ev = expMatch && sampleIdx.length ? matchExposure(beforeCols, pct(filmCols.map(c => srgbToLab(c)[0]), 0.5), look, file) : 0;
      const kin = render(before, paramsFor(look, file, ev));
      const kinCols = sampleIdx.map(i => px(kin, i));
      const d = kinCols.map((c, i) => dE(c, filmCols[i]));
      const diffs = describe(lookStats(kinCols), lookStats(filmCols));
      console.log(`  alignment score ${al.score.toFixed(2)} (1 = perfect), usable ${(usable * 100).toFixed(0)}% of the frame, exposure match ${ev >= 0 ? "+" : ""}${ev.toFixed(2)} stops`);
      if (al.score < 0.35 || usable < 0.2) console.log("  ! The shots don't line up well (different framing or moment). Treat these numbers with care.");
      console.log(`  SCENE: mean ΔE00 ${mean(d).toFixed(1)}, median ${pct(d, 0.5).toFixed(1)}, 90% of pixels within ${pct(d, 0.9).toFixed(1)}`);
      for (const s of diffs) console.log(`   * Kinora's ${s}`);
      if (!diffs.length) console.log("   * Tone, contrast, saturation and shadow/highlight colour all within the noise.");
      csv.push([key, src, "scene", look, ev.toFixed(2), mean(d).toFixed(2), pct(d, 0.5).toFixed(2), pct(d, 0.9).toFixed(2), Math.max(...d).toFixed(2), usable.toFixed(2), `"${diffs.join("; ")}"`].join(","));
      scoreRows.push({ key, src, kind: "scene", mean: mean(d) });
      (learn[src] ??= []).push(pair);
      // Pictures: phone | Kinora | film, and same-size Kinora/film images for the blind vote
      const filmShown = Uint8ClampedArray.from(al.after); for (let i = 0; i < mask.length; i++) if (!al.mask[i]) { filmShown[i * 4] = filmShown[i * 4 + 1] = filmShown[i * 4 + 2] = 20; }
      await sheet([{ ...before, label: `${src} (as shot)` }, { data: kin, width: before.width, height: before.height, label: `Kinora ${look}` }, { data: filmShown, width: before.width, height: before.height, label: "film scan (aligned)" }],
        path.join(outDir, `${key}_${src}__compare.jpg`));
      // Blind-vote images: crop both to the area the film covers, same size, no labels
      let x0 = before.width, y0 = before.height, x1 = 0, y1 = 0;
      for (let y = 0; y < before.height; y++) for (let x = 0; x < before.width; x++) if (al.mask[y * before.width + x]) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
      const crop = { left: x0 + 2, top: y0 + 2, width: Math.max(16, x1 - x0 - 4), height: Math.max(16, y1 - y0 - 4) };
      for (const [name, data] of [["kinora", kin], ["film", al.after]] as const)
        await sharp(Buffer.from(data), { raw: { width: before.width, height: before.height, channels: 4 } }).removeAlpha().extract(crop).jpeg({ quality: 90 }).toFile(path.join(outDir, "for-blind-vote", `${key}_${src}__${name}.jpg`));
    }
  }

  // One learned LUT across all scene pairs: how consistent is the film, and how close does a learned look get?
  for (const [src, pairs] of Object.entries(learn)) {
    if (pairs.length < 2) continue;
    const base = { size: 33, title: "base", data: bakeLut({ ...DEFAULT_PARAMS, look: "neutral", unbake: 0.5 }, null, 33) };
    const fit = fitPairsRobust(pairs, c => sampleCustom(base, c), "film pairs");
    const kin = mean(scoreRows.filter(r => r.src === src && r.kind === "scene").map(r => r.mean));
    console.log(`\n=== Pair learner on ${pairs.length} ${src} scene pairs: one learned LUT fits the film at ΔE00 ${fit.deltaE.toFixed(1)} (in-sample), Kinora's stock at ${kin.toFixed(1)}.`);
    console.log("    A big gap means the film has something the stock model misses; a small one means Kinora is about as close as a fitted LUT.");
  }

  await fs.writeFile(path.join(outDir, "scores.csv"), csv.join("\n") + "\n");
  if (!scoreRows.length) { console.log("\nNo pairs found. Check the file names (see the guide)."); return; }
  console.log("\n" + "-".repeat(72));
  console.log("SUMMARY (ΔE00, lower is closer to the film; under ~3 is hard to tell apart side by side, 3-6 is close, over 10 is a different look)");
  for (const r of scoreRows) console.log(`  ${r.key.padEnd(26)} ${r.src.padEnd(6)} ${r.kind.padEnd(6)} ${r.mean.toFixed(1)}`);
  console.log(`Saved: ${path.join(outDir, "scores.csv")}, side-by-side sheets, and for-blind-vote/ images.`);
}

main().catch(e => { console.error(e instanceof Error ? e.message : e); process.exitCode = 2; });
