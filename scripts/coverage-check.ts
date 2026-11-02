/**
 * Coverage sanity check: does the solver's reported `coverage` match the
 * number of distinct quantised colours actually present in the frame?
 *
 * If `populated` were tiny for a 900k-pixel photograph, the reported coverage
 * would be misleading (and any "recommend a grid from coverage" feature built
 * on it would be wrong).
 */

import sharp from "sharp";
import path from "node:path";
import { solvePairedLUT } from "../server/features/lut/paired";

async function countCells(buf: Buffer, w: number, h: number, n: number) {
  const { data } = await sharp(buf)
    .resize(w, h, { fit: "fill" })
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const seen = new Set<number>();
  for (let i = 0; i < data.length; i += 3) {
    const r = Math.round((data[i] / 255) * (n - 1));
    const g = Math.round((data[i + 1] / 255) * (n - 1));
    const b = Math.round((data[i + 2] / 255) * (n - 1));
    seen.add((b * n + g) * n + r);
  }
  return { distinct: seen.size, cells: n ** 3, coverage: seen.size / n ** 3, pixels: data.length / 3 };
}

async function main() {
  const beforePath = path.join(process.cwd(), "attached_assets", "stock_images", "cinematic_film_scene_3b85db8f.jpg");
  const afterPath = path.join(process.cwd(), "attached_assets", "stock_images", "cinematic_film_scene_1a3fcc2b.jpg");
  const bBuf = await sharp(beforePath).png().toBuffer();
  const aBuf = await sharp(afterPath).png().toBuffer();

  const meta = await sharp(bBuf).metadata();
  const bw = meta.width || 0;
  const bh = meta.height || 0;
  const scale = Math.min(1, 960 / Math.max(bw, bh));
  const w = Math.max(1, Math.round(bw * scale));
  const h = Math.max(1, Math.round(bh * scale));
  console.log(`frame ${bw}x${bh} -> solver working size ${w}x${h} (${w * h} px)`);
  console.log("");

  for (const n of [17, 33, 65]) {
    const independent = await countCells(bBuf, w, h, n);
    const solved = await solvePairedLUT(bBuf, aBuf, n, 100);
    console.log(
      `n=${String(n).padEnd(2)}  distinct cells=${String(independent.distinct).padStart(7)}  ` +
        `independent coverage=${independent.coverage.toFixed(4)}  ` +
        `solver coverage=${solved.coverage.toFixed(4)}  ` +
        `match=${Math.abs(independent.coverage - solved.coverage) < 1e-9 ? "YES" : "NO"}`
    );
  }
  console.log("");
  console.log("distinct cells = unique quantised RGB triples in the BEFORE frame.");
  console.log("solver coverage = populated(cells with >=1 pixel) / n^3, same definition.");
}

main().catch((e) => { console.error(e); process.exit(1); });
