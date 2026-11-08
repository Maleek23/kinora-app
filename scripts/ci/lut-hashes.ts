/**
 * LUT byte-identity gate. Bakes a small, fixed subset of looks with the same
 * export code Develop and the pack builder use (pipeline.ts bakeLut/writeCube,
 * logexport.ts bakeLogLut/writeLogCube) and compares each .cube's SHA-256 with
 * the approved hashes in scripts/ci/lut-hashes.json.
 *
 *   npx tsx scripts/ci/lut-hashes.ts            check (exit 1 on any difference)
 *   npx tsx scripts/ci/lut-hashes.ts --update   approve the current output
 *   npx tsx scripts/ci/lut-hashes.ts --out dir  also write the .cube files there
 *
 * A changed hash means the colour of an exported LUT changed. That is a
 * release gate (operating plan, section 11): either fix the regression or
 * re-approve with --update and say why in the pull request.
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { DEFAULT_PARAMS, LOOKS, bakeLut, lookOnly, pickLook, writeCube, type LabParams } from "../../client/src/lib/lab/pipeline";
import { LOG_SPACES } from "../../client/src/lib/lab/logspaces";
import { bakeLogLut, writeLogCube, type LogLutOutput } from "../../client/src/lib/lab/logexport";
import { CINE_PRINT_PACK } from "../../client/src/lib/lab/styles";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "../..");
const HASHES = path.join(ROOT, "scripts/ci/lut-hashes.json");
const args = process.argv.slice(2);
const UPDATE = args.includes("--update");
const outIdx = args.indexOf("--out");
const OUT = outIdx >= 0 ? path.resolve(args[outIdx + 1]) : null;

/** Looks: the flagship, two film stocks, one style, and the first Cine Print entry. */
const LOOK_IDS = ["kinora-k1", "film-250d", "film-500t", CINE_PRINT_PACK[0].id];
/** Inputs: Develop's Rec.709 cube, Apple Log (Simple project), DJI after DJI's LUT, and Resolve Color Managed (DWG). */
const INPUTS: { tag: string; space: string | null; output?: LogLutOutput }[] = [
  { tag: "rec709", space: null },
  { tag: "applelog", space: "applelog" },
  { tag: "dji-dlogm", space: "rec709-camera" },
  { tag: "dwg-managed", space: "davinci-intermediate", output: "dwg" },
];
const SIZE = 33;

const paramsFor = (id: string) => {
  const look = LOOKS.find(l => l.id === id);
  if (!look) throw new Error(`unknown look ${id}`);
  return { look, p: lookOnly({ ...DEFAULT_PARAMS, ...pickLook(DEFAULT_PARAMS, id) } as LabParams) };
};

async function bake(p: LabParams, name: string, inp: (typeof INPUTS)[number]): Promise<string> {
  if (!inp.space) return writeCube(bakeLut(p, null, SIZE), SIZE, name);
  const space = LOG_SPACES.find(s => s.id === inp.space);
  if (!space) throw new Error(`unknown log space ${inp.space}`);
  const out = inp.output ?? "rec709g24";
  return writeLogCube(await bakeLogLut(p, null, space, SIZE, undefined, out), SIZE, name, space, out);
}

const t0 = Date.now();
const got: Record<string, string> = {};
for (const id of LOOK_IDS) {
  const { look, p } = paramsFor(id);
  for (const inp of INPUTS) {
    const key = `${id}__${inp.tag}__${SIZE}`;
    const text = await bake(p, look.name, inp);
    got[key] = crypto.createHash("sha256").update(text).digest("hex");
    if (OUT) { fs.mkdirSync(OUT, { recursive: true }); fs.writeFileSync(path.join(OUT, `${key}.cube`), text); }
  }
}
const secs = ((Date.now() - t0) / 1000).toFixed(1);

if (UPDATE) {
  fs.writeFileSync(HASHES, JSON.stringify({ note: "Approved .cube SHA-256s. Re-approve only with a reason in the PR: npx tsx scripts/ci/lut-hashes.ts --update", size: SIZE, hashes: got }, null, 2) + "\n");
  console.log(`Approved ${Object.keys(got).length} LUT hashes in ${secs} s -> ${path.relative(ROOT, HASHES)}`);
  process.exit(0);
}

const approved: Record<string, string> = JSON.parse(fs.readFileSync(HASHES, "utf8")).hashes;
let bad = 0;
for (const key of new Set([...Object.keys(approved), ...Object.keys(got)])) {
  if (approved[key] === got[key]) { console.log(`ok    ${key}`); continue; }
  bad++;
  console.log(`DIFF  ${key}\n      approved ${approved[key] ?? "(none)"}\n      now      ${got[key] ?? "(not baked)"}`);
}
console.log(`${Object.keys(got).length - bad}/${Object.keys(got).length} LUTs byte-identical (${secs} s).`);
if (bad) {
  console.log("A LUT's colour changed. Fix the regression, or approve it with --update and explain why in the PR.");
  process.exit(1);
}
