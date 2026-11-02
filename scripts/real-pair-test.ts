/**
 * Real-frame replication test.
 *
 * Uses an actual graded pair from the repo - the same photograph, delivered in
 * two grades (warm/contrasty vs teal). Sourced from attached_assets and
 * verified to be the same frame by eye.
 *
 * Reports:
 *   - full frame    : what the app's UI number (meanDeltaE) actually measures
 *   - left 60% -> right 40%  : held out by region, pair solver
 *   - top 60% -> bottom 40%  : held out by region, pair solver
 *   - same regions, single-frame path ("emulator" mode)
 *
 * "reprod" = 1 - residualDE00 / gradeDE00. 100% = grade reproduced exactly on
 * unseen content; 0% = no better than leaving the frame alone; negative = worse.
 */

import sharp from "sharp";
import path from "node:path";
import { generatePairedLUT } from "../server/features/lut/paired";
import { generateLUT } from "../server/features/lut/generator";
import { readCube, applyLut, deltaE2000, rgbToLab, type Vec3, type Lut3D } from "../packages/color-core/src/index";

async function rawFloat(buf: Buffer): Promise<Float64Array> {
  const { data } = await sharp(buf).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const f = new Float64Array(data.length);
  for (let i = 0; i < data.length; i++) f[i] = data[i] / 255;
  return f;
}

async function evalLut(lut: Lut3D, beforeBuf: Buffer, afterBuf: Buffer) {
  const B = await rawFloat(beforeBuf);
  const A = await rawFloat(afterBuf);
  const res: number[] = [];
  const base: number[] = [];
  const n = Math.min(B.length, A.length);
  for (let i = 0; i + 2 < n; i += 3) {
    const src: Vec3 = [B[i], B[i + 1], B[i + 2]];
    const want: Vec3 = [A[i], A[i + 1], A[i + 2]];
    const got = applyLut(lut, src, "tetrahedral");
    res.push(deltaE2000(rgbToLab(got), rgbToLab(want)));
    base.push(deltaE2000(rgbToLab(src), rgbToLab(want)));
  }
  return { res, base };
}

const mean = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length;
const maxOf = (a: number[]) => a.reduce((x, y) => (y > x ? y : x), 0);
const pct = (a: number[], p: number) => {
  const s = [...a].sort((x, y) => x - y);
  return s[Math.min(s.length - 1, Math.floor(p * s.length))];
};

function row(label: string, grid: number, reported: string, res: number[], base: number[], ms: number) {
  const mRes = mean(res);
  const mBase = mean(base);
  console.log(
    [
      label.padEnd(30),
      `${grid}^3`.padEnd(6),
      reported.padStart(8),
      mRes.toFixed(2).padStart(7),
      pct(res, 0.95).toFixed(2).padStart(7),
      maxOf(res).toFixed(2).padStart(7),
      mBase.toFixed(2).padStart(9),
      `${((1 - mRes / mBase) * 100).toFixed(0)}%`.padStart(8),
      `${ms}ms`.padStart(7),
    ].join(" ")
  );
}

interface Rect { left: number; top: number; width: number; height: number }

async function main() {
  const beforePath = path.join(process.cwd(), "attached_assets", "stock_images", "cinematic_film_scene_3b85db8f.jpg");
  const afterPath = path.join(process.cwd(), "attached_assets", "stock_images", "cinematic_film_scene_1a3fcc2b.jpg");
  const meta = await sharp(beforePath).metadata();
  const FW = meta.width || 0;
  const FH = meta.height || 0;
  const cutX = Math.round(FW * 0.6);
  const cutY = Math.round(FH * 0.6);
  const full: Rect = { left: 0, top: 0, width: FW, height: FH };

  const bFull = await sharp(beforePath).png().toBuffer();
  const aFull = await sharp(afterPath).png().toBuffer();

  console.log("");
  console.log(`Real graded frame pair ${FW}x${FH} (warm -> teal)`);
  console.log("");
  console.log(
    "case".padEnd(30), "grid".padEnd(6), "reported".padStart(8), "mean".padStart(7),
    "p95".padStart(7), "max".padStart(7), "gradeDE00".padStart(9), "reprod".padStart(8), "solve".padStart(7)
  );
  console.log("-".repeat(109));

  // 1. In-sample: what the app reports vs an independent recomputation.
  for (const g of [33, 65]) {
    const t0 = Date.now();
    const solved = await generatePairedLUT(bFull, aFull, g, 100, ".cube");
    const ms = Date.now() - t0;
    const { res, base } = await evalLut(readCube(solved.lutData).lut, bFull, aFull);
    row("full frame (in-sample)", g, solved.meanDeltaE.toFixed(2), res, base, ms);
  }

  // 2. Held out by region.
  const splits: Array<[string, Rect, Rect]> = [
    ["left 60% -> right 40%", { left: 0, top: 0, width: cutX, height: FH }, { left: cutX, top: 0, width: FW - cutX, height: FH }],
    ["top 60% -> bottom 40%", { left: 0, top: 0, width: FW, height: cutY }, { left: 0, top: cutY, width: FW, height: FH - cutY }],
  ];

  for (const [label, tr, te] of splits) {
    const bT = await sharp(bFull).extract(tr).png().toBuffer();
    const aT = await sharp(aFull).extract(tr).png().toBuffer();
    const bE = await sharp(bFull).extract(te).png().toBuffer();
    const aE = await sharp(aFull).extract(te).png().toBuffer();

    for (const g of [33, 65]) {
      const t0 = Date.now();
      const solved = await generatePairedLUT(bT, aT, g, 100, ".cube");
      const ms = Date.now() - t0;
      const { res, base } = await evalLut(readCube(solved.lutData).lut, bE, aE);
      row(label, g, solved.meanDeltaE.toFixed(2), res, base, ms);
    }
    for (const g of [33, 65]) {
      const t0 = Date.now();
      const cube = await generateLUT(aT, g, 100, ".cube");
      const ms = Date.now() - t0;
      const { res, base } = await evalLut(readCube(cube).lut, bE, aE);
      row(`${label} [1 frame]`, g, "-", res, base, ms);
    }
  }

  console.log("");
  console.log("gradeDE00 = mean perceptual distance the grade itself moves colours on the test region.");
  console.log("reprod    = share of that distance the LUT recovers.");
  console.log("");
}

main().catch((e) => { console.error(e); process.exit(1); });
