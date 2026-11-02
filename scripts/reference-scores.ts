/**
 * Score the four reference grades with their 65³ fits.
 *
 * reproduced = 1 - residualΔE00 / gradeΔE00, on the frames the LUT was fitted
 * from (in-sample). Same definition as scripts/make-test-lut.ts.
 *
 * Run:
 *   npx esbuild scripts/reference-scores.ts --bundle --platform=node \
 *     --packages=external --format=esm --outfile=.tmp/reference-scores.mjs
 *   node .tmp/reference-scores.mjs
 */
import fs from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import {
  readCube,
  applyLut,
  deltaE2000,
  rgbToLab,
  type Vec3,
} from "../packages/color-core/src/index";

const ROOT = process.cwd();
const DIR = path.join(ROOT, "attached_assets", "reference_grades");

const GRADES: Array<[string, string, string]> = [
  ["Licorice", "01_licorice", "lut_01_licorice_65.cube"],
  ["Cliff", "03_cliff", "lut_03_cliff_65.cube"],
  ["Gems", "05_gems", "lut_05_gems_65.cube"],
  ["Bat", "07_bat", "lut_07_bat_65.cube"],
];

async function raw(name: string): Promise<Buffer> {
  return sharp(path.join(DIR, name)).removeAlpha().raw().toBuffer();
}

async function main() {
  const before = await raw("00_before.png");
  let worst = 100;
  let best = 0;
  let allStrength = 0;
  let allResidual = 0;
  let allN = 0;
  const allResiduals: number[] = [];

  for (const [name, image, cube] of GRADES) {
    const after = await raw(`${image}.png`);
    const { lut } = readCube(await fs.readFile(path.join(DIR, cube), "utf8"));
    const count = Math.min(before.length, after.length);
    let strength = 0;
    let residual = 0;
    let n = 0;
    const residuals: number[] = [];

    for (let i = 0; i + 2 < count; i += 3) {
      const src: Vec3 = [before[i] / 255, before[i + 1] / 255, before[i + 2] / 255];
      const tgt: Vec3 = [after[i] / 255, after[i + 1] / 255, after[i + 2] / 255];
      strength += deltaE2000(rgbToLab(src), rgbToLab(tgt));
      const out = applyLut(lut, src, "tetrahedral");
      const d = deltaE2000(rgbToLab(out), rgbToLab(tgt));
      residual += d;
      residuals.push(d);
      n += 1;
    }

    residuals.sort((a, b) => a - b);
    const meanStrength = strength / n;
    const meanResidual = residual / n;
    const reproduced = Math.round((1 - meanResidual / meanStrength) * 100);
    worst = Math.min(worst, reproduced);
    best = Math.max(best, reproduced);
    allStrength += strength;
    allResidual += residual;
    allN += n;
    for (const d of residuals) allResiduals.push(d);
    const p95 = residuals[Math.floor(residuals.length * 0.95)];
    const max = residuals[residuals.length - 1];

    console.log(
      `${name.padEnd(9)} strength ${meanStrength.toFixed(2)}  mean ${meanResidual
        .toFixed(2)
        .padStart(5)}  p95 ${p95.toFixed(2).padStart(5)}  max ${max
        .toFixed(2)
        .padStart(5)}  reproduced ${String(reproduced).padStart(3)}%`,
    );
  }

  allResiduals.sort((a, b) => a - b);
  const allMeanStrength = allStrength / allN;
  const allMeanResidual = allResidual / allN;
  const allReproduced = Math.round((1 - allMeanResidual / allMeanStrength) * 100);
  const allP95 = allResiduals[Math.floor(allResiduals.length * 0.95)];
  const allMax = allResiduals[allResiduals.length - 1];

  console.log(
    `\nall       strength ${allMeanStrength.toFixed(2)}  mean ${allMeanResidual
      .toFixed(2)
      .padStart(5)}  p95 ${allP95.toFixed(2).padStart(5)}  max ${allMax
      .toFixed(2)
      .padStart(5)}  reproduced ${String(allReproduced).padStart(3)}%`,
  );
  console.log(`\nrange: ${worst}% – ${best}%`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
