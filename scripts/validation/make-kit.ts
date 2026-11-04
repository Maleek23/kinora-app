/**
 * Builds the data half of the round-trip kit from the current engine:
 * test charts (Rec.709 plus the log encodings Kinora exports LUTs for), the
 * kit's .cube files, the expected result of every chart through every LUT, an
 * overview sheet, and a note on how closely each .cube matches the engine.
 *
 *   npx tsx scripts/validation/make-kit.ts --out <folder>
 *
 * The folder gets charts/, luts/, expected/ and ABOUT-THE-LUTS.txt. Re-run it
 * whenever the engine changes: the kit's LUTs and expected images are only
 * valid for the engine they were baked from.
 */
import fs from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { transform, transformScene } from "../../client/src/lib/lab/pipeline";
import { logToScene, srgbToRec709g24 } from "../../client/src/lib/lab/logspaces";
import { deltaE2000, rgbToLab } from "../../packages/color-core/src/index";
import {
  KIT_CHARTS, KIT_LOOKS, CHART_VERSION, applyCube, applyCubeImage, bakeKitCube, chartFileBase, chartLayout, cubeFileName, display,
  encodeColour, encodeImage, lookParams, parseCube, refFileBase, renderChart, writeImage, type Img, type RGB,
} from "./kit";

const args = process.argv.slice(2);
const out = path.resolve(args[args.indexOf("--out") + 1] ?? "validation-kit");

/** The engine's own answer for one chart colour (no LUT in between). */
function engine(lookId: string, c: RGB, space: (typeof KIT_CHARTS)[number]["space"]): RGB {
  const p = lookParams(lookId);
  if (!space) return transform(c, p, null) as RGB;
  const ev = Math.pow(2, p.exposure);
  const wb = [1 + 0.18 * p.temperature + 0.04 * p.tint, 1 - 0.08 * p.tint, 1 - 0.18 * p.temperature + 0.04 * p.tint];
  const lin = logToScene(space, c);
  const o = transformScene([lin[0] * ev * wb[0], lin[1] * ev * wb[1], lin[2] * ev * wb[2]], p, null);
  return o.map(srgbToRec709g24) as RGB;
}

async function tile(img: Img, label: string, w = 480, h = 270): Promise<Buffer> {
  const b = Buffer.alloc(img.d.length);
  for (let i = 0; i < b.length; i++) b[i] = Math.round(Math.min(1, Math.max(0, img.d[i])) * 255);
  const pic = await sharp(b, { raw: { width: img.w, height: img.h, channels: 3 } }).resize(w, h).png().toBuffer();
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="30"><rect width="${w}" height="30" fill="#111"/><text x="8" y="21" font-family="DejaVu Sans, sans-serif" font-size="15" fill="#eee">${label.replace(/&/g, "&amp;").replace(/</g, "&lt;")}</text></svg>`;
  return sharp({ create: { width: w, height: h + 30, channels: 3, background: "#111" } })
    .composite([{ input: Buffer.from(svg), top: 0, left: 0 }, { input: pic, top: 30, left: 0 }]).png().toBuffer();
}

async function main() {
  for (const d of ["charts", "luts", "expected"]) await fs.mkdir(path.join(out, d), { recursive: true });
  const rec = await renderChart(`Kinora test chart ${CHART_VERSION} - Rec.709 Gamma 2.4 - do not resize, crop or colour-manage`);
  const { patches } = chartLayout();
  const about: string[] = [
    "ABOUT THE LUTS IN THIS KIT",
    "==========================",
    `Baked from the Kinora engine on ${new Date().toISOString().slice(0, 10)}, exactly as Kinora exports them (33-point Rec.709 cubes, 65-point log cubes).`,
    "",
    "Rec.709 LUTs   (Kinora_<look>__rec709.cube): for normal video and photos (iPhone, DJI 'Normal', any Rec.709 clip).",
    "Log LUTs       (Kinora_<look>__davinci-intermediate.cube / __applelog.cube): camera log in, Rec.709 Gamma 2.4 out.",
    "               For a 'DaVinci YRGB' (not colour-managed) Resolve project.",
    "Color Managed  (Kinora_<look>__dwg-managed.cube): DaVinci WG/Intermediate in, DaVinci WG/Intermediate out, for a",
    "               'DaVinci YRGB Color Managed' project (DWG timeline, Rec.709 Gamma 2.4 output, Output DRT None).",
    "               Its expected/ images show the picture AFTER Resolve's output transform, i.e. the Rec.709 you see.",
    "",
    "How closely each .cube reproduces the engine itself (81 chart patches, ΔE00; under 1 is invisible):",
  ];
  const sheet: { input: Buffer; top: number; left: number }[] = [];
  let row = 0;
  for (const chart of KIT_CHARTS) {
    const label = chart.output === "dwg"
      ? `Kinora test chart ${CHART_VERSION} - DaVinci WG/Intermediate - Color Managed test: set Input Color Space to DaVinci WG/Intermediate`
      : chart.space ? `Kinora test chart ${CHART_VERSION} - ${chart.name} encoded - use with the matching log LUT` : "";
    const img = chart.space ? encodeImage(await renderChart(label), chart.space) : rec;
    const base = path.join(out, "charts", chartFileBase(chart));
    await writeImage(img, `${base}.tif`, "tiff16");
    await writeImage(img, `${base}.png`, "png16");
    if (!chart.space) await writeImage(img, `${base}_8bit.png`, "png8");
    sheet.push({ input: await tile(img, `Chart: ${chart.name} (input)`), top: row * 300, left: 0 });
    let col = 1;
    for (const look of KIT_LOOKS) {
      const text = await bakeKitCube(look, chart);
      await fs.writeFile(path.join(out, "luts", cubeFileName(look, chart)), text);
      const lut = parseCube(text);
      const raw = applyCubeImage(img, lut);
      const res = chart.output ? { ...raw, d: raw.d.map(v => v) } : raw;
      if (chart.output) for (let i = 0; i < res.d.length; i += 3) { const v = display(chart, [raw.d[i], raw.d[i + 1], raw.d[i + 2]]); res.d[i] = v[0]; res.d[i + 1] = v[1]; res.d[i + 2] = v[2]; }
      await writeImage(res, path.join(out, "expected", `${refFileBase(look, chart)}.png`), "png16");
      sheet.push({ input: await tile(res, `${look.name} - ${chart.key}`), top: row * 300, left: col++ * 480 });
      const d = patches.map(p => {
        const enc = encodeColour(p.rgb, chart.space);
        const a = display(chart, applyCube(lut, enc)), b = engine(look.id, enc, chart.space);
        return deltaE2000(rgbToLab(a), rgbToLab(b));
      });
      const worst = patches[d.indexOf(Math.max(...d))].name;
      about.push(`  ${(cubeFileName(look, chart) + (chart.output ? " *" : "")).padEnd(46)} mean ${(d.reduce((s, v) => s + v, 0) / d.length).toFixed(2)}  worst ${Math.max(...d).toFixed(2)} (${worst})`);
      console.log(`baked ${cubeFileName(look, chart)}`);
    }
    row++;
  }
  await sharp({ create: { width: 4 * 480, height: row * 300, channels: 3, background: "#111" } }).composite(sheet).jpeg({ quality: 88 }).toFile(path.join(out, "expected", "OVERVIEW.jpg"));
  about.push("", "The round-trip test compares an app's result with the .cube applied exactly (tetrahedral interpolation),",
    "so it measures the app, not the cube. The numbers above show how faithful each cube is to the engine.",
    "Log cubes: the larger 'worst' values are 100%-saturated Rec.709 primaries (pure green/blue). In log they sit on the",
    "edge of the Rec.709 gamut, where the look changes very fast; a 65-point cube can't follow that edge exactly. Real",
    "footage almost never reaches those colours. Skin, greys and the colour checker stay within about 1 ΔE00; a few other",
    "fully saturated hues reach 1-4.",
    "* Color Managed cubes are measured after Resolve's output transform (Output DRT None), against the same engine",
    "  answer as the Rec.709 log cube: the round trip through DWG adds no error of its own (it is exact to 1e-12).",
    "", "Looks:", ...KIT_LOOKS.map(l => `  ${l.key.padEnd(12)} ${l.name}: ${l.why}`), "");
  await fs.writeFile(path.join(out, "ABOUT-THE-LUTS.txt"), about.join("\n"));
  console.log(`Kit data written to ${out}`);
}

main().catch(e => { console.error(e); process.exitCode = 1; });
