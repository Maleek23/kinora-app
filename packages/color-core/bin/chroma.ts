#!/usr/bin/env node
/**
 * chroma — the CLI door to color-core.
 *
 * Scientists and pipeline TDs trust tools they can script and diff. This wraps
 * the exact same engine the web UI uses.
 *
 * Usage:
 *   node packages/color-core/bin/chroma.ts build [options]
 *
 * Options:
 *   --grid <n>        LUT grid size (default 33)
 *   --interp <t>      tetrahedral | trilinear (default tetrahedral)
 *   --look <name>     demo | identity (default demo)
 *   --budget <name>   draft | cinema | broadcast (default cinema)
 *   --out <file>      write .cube to file
 *   --report <file>   write validation CSV to file
 *   --space <id>      informational tag for the report
 */

import { writeFileSync } from "node:fs";
import {
  sampleLut, goldenSet, validateLut, checkBudget, BUDGETS, reportToCsv, writeCube,
  demoLook, identity, COLOR_SCIENCE_VERSION,
  type Interp, type Vec3,
} from "../src/index.ts";

interface Args {
  grid: number;
  interp: Interp;
  look: "demo" | "identity";
  budget: keyof typeof BUDGETS;
  out?: string;
  report?: string;
  space: string;
}

function parseArgs(argv: string[]): Args {
  const a: Args = { grid: 33, interp: "tetrahedral", look: "demo", budget: "cinema", space: "srgb" };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    const v = argv[i + 1];
    switch (k) {
      case "--grid": a.grid = parseInt(v, 10); i++; break;
      case "--interp": a.interp = v as Interp; i++; break;
      case "--look": a.look = v as Args["look"]; i++; break;
      case "--budget": a.budget = v as Args["budget"]; i++; break;
      case "--out": a.out = v; i++; break;
      case "--report": a.report = v; i++; break;
      case "--space": a.space = v; i++; break;
    }
  }
  return a;
}

const args = parseArgs(process.argv.slice(2));
if (process.argv[2] !== "build") {
  console.log("chroma build [--grid 33] [--interp tetrahedral] [--look demo] [--budget cinema] [--out look.cube] [--report report.csv]");
  process.exit(process.argv[2] ? 2 : 0);
}

const fn = args.look === "identity" ? identity : demoLook;
const t0 = performance.now();
const lut = sampleLut(fn, args.grid);
const buildMs = performance.now() - t0;

const t1 = performance.now();
const golden: readonly Vec3[] = goldenSet(12, 1337);
const report = validateLut(lut, fn, golden, { interp: args.interp });
const validateMs = performance.now() - t1;

const budget = BUDGETS[args.budget];
const gate = checkBudget(report, budget);

const meta = {
  colorScienceVersion: COLOR_SCIENCE_VERSION,
  grid: args.grid,
  interp: args.interp,
  look: args.look,
  space: args.space,
  golden_points: report.n,
  budget: budget.name,
  gate: gate.pass ? "PASS" : "FAIL",
};

console.log(`\nchroma build — color-core v${COLOR_SCIENCE_VERSION}`);
console.log(`  look=${args.look}  grid=${args.grid}^3  interp=${args.interp}  space=${args.space}`);
console.log(`  build ${buildMs.toFixed(1)} ms   validate ${validateMs.toFixed(1)} ms   golden n=${report.n}`);
console.log("");
console.log(`  ΔE2000   mean ${report.mean.toFixed(3)}   p50 ${report.p50.toFixed(3)}   p95 ${report.p95.toFixed(3)}   p99 ${report.p99.toFixed(3)}   max ${report.max.toFixed(3)} (diagnostic)`);
console.log(`  zones    shadows ${report.byZone.shadows.toFixed(3)}   midtones ${report.byZone.midtones.toFixed(3)}   highlights ${report.byZone.highlights.toFixed(3)}`);
console.log(`  gamut    ${(100 - report.outOfGamutPct).toFixed(1)}% of golden in-gamut`);
console.log(`  worst    input [${report.worst.input.map((x) => x.toFixed(3)).join(", ")}]  ΔE ${report.worst.dE.toFixed(3)}`);
console.log("");
console.log(`  budget '${budget.name}' (mean<=${budget.meanMax} p95<=${budget.p95Max} p99<=${budget.p99Max}) -> ${gate.pass ? "PASS" : "FAIL"}`);
if (!gate.pass) for (const f of gate.failures) console.log(`    ! ${f}`);

if (args.out) {
  const cube = writeCube(lut, {
    title: `chroma ${args.look} look`,
    provenance: {
      colorScienceVersion: COLOR_SCIENCE_VERSION,
      grid: args.grid,
      interp: args.interp,
      look: args.look,
      mean_dE2000: report.mean.toFixed(4),
      p95_dE2000: report.p95.toFixed(4),
      p99_dE2000: report.p99.toFixed(4),
    },
  });
  writeFileSync(args.out, cube, "utf8");
  console.log(`\n  wrote ${args.out} (${cube.length} bytes)`);
}
if (args.report) {
  writeFileSync(args.report, reportToCsv(report, meta), "utf8");
  console.log(`  wrote ${args.report}`);
}

process.exit(gate.pass ? 0 : 1);
