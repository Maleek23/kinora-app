/**
 * Builds a LUT from the real graded still pair, for use with video-lut-check.
 *
 * Usage: node make-test-lut.mjs [gridSize] [outPath]
 */
import fs from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { generatePairedLUT } from "../server/features/lut/paired";
import { deltaE2000, rgbToLab } from "../packages/color-core/src/index";

/** Mean dE00 between the ungraded and graded frames: how strong the look is. */
async function gradeStrength(before: Buffer, after: Buffer): Promise<number> {
  const a = await sharp(before).resize(256).removeAlpha().raw().toBuffer();
  const b = await sharp(after).resize(256).removeAlpha().raw().toBuffer();
  let sum = 0;
  let n = 0;
  for (let i = 0; i + 2 < Math.min(a.length, b.length); i += 3) {
    sum += deltaE2000(
      rgbToLab([a[i] / 255, a[i + 1] / 255, a[i + 2] / 255]),
      rgbToLab([b[i] / 255, b[i + 1] / 255, b[i + 2] / 255])
    );
    n++;
  }
  return n ? sum / n : 0;
}

const ROOT = process.cwd();
const BEFORE = process.argv[4]
  ? path.resolve(process.argv[4])
  : path.join(ROOT, "attached_assets", "stock_images", "cinematic_film_scene_3b85db8f.jpg");
const AFTER = process.argv[5]
  ? path.resolve(process.argv[5])
  : path.join(ROOT, "attached_assets", "stock_images", "cinematic_film_scene_1a3fcc2b.jpg");

async function main() {
  const grid = Number(process.argv[2] || 33);
  const out = path.resolve(process.argv[3] || path.join(ROOT, "attached_assets", "video_test", `pair_${grid}.cube`));

  const before = await fs.readFile(BEFORE);
  const after = await fs.readFile(AFTER);
  const solved = await generatePairedLUT(before, after, grid, 100, ".cube");

  await fs.mkdir(path.dirname(out), { recursive: true });
  await fs.writeFile(out, solved.lutData, "utf8");

  const strength = await gradeStrength(before, after);
  console.log(`grid        : ${grid}^3`);
  console.log(`grade str.  : ${strength.toFixed(2)} dE00 between before and after`);
  console.log(`reproduced  : ${Math.round((1 - solved.meanDeltaE / strength) * 100)}% (in-sample)`);
  console.log(`coverage    : ${(solved.coverage * 100).toFixed(1)}%`);
  console.log(`mean dE00   : ${solved.meanDeltaE.toFixed(2)}`);
  console.log(`max dE00    : ${solved.maxDeltaE.toFixed(2)}`);
  console.log(`written     : ${out}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
