/**
 * Validation: the whole reason color-core exists.
 *
 * Given a continuous transform `fn` and its LUT approximation, measure the
 * per-color error with CIEDE2000 over a deterministic golden set of inputs,
 * and report the DISTRIBUTION (mean / median / p95 / max / per-zone / per-hue),
 * not just the average. A LUT can score well on average while destroying a
 * critical color; tail metrics are the control.
 */

import { mulberry32, type Vec3 } from "./math.ts";
import { rgbToLab, labToLch, type Lab } from "./spaces.ts";
import { deltaE2000 } from "./ciede2000.ts";
import { applyLut, isInGamut, type Interp, type Lut3D } from "./lut.ts";

/** Deterministic golden sample set: corners + neutral axis + jittered strata. */
export function goldenSet(divisions = 10, seed = 1337): Vec3[] {
  const out: Vec3[] = [];
  const seen = new Set<string>();
  const push = (v: Vec3) => {
    const key = v.map((x) => x.toFixed(6)).join(",");
    if (!seen.has(key)) { seen.add(key); out.push(v); }
  };

  // 8 cube corners
  for (const r of [0, 1]) for (const g of [0, 1]) for (const b of [0, 1]) push([r, g, b]);
  // neutral axis (critical: hue casts on grays are a classic defect)
  for (let i = 0; i <= 32; i++) push([i / 32, i / 32, i / 32]);

  // jittered stratified samples (deterministic)
  const rand = mulberry32(seed);
  for (let r = 0; r < divisions; r++) {
    for (let g = 0; g < divisions; g++) {
      for (let b = 0; b < divisions; b++) {
        push([
          (r + rand()) / divisions,
          (g + rand()) / divisions,
          (b + rand()) / divisions,
        ]);
      }
    }
  }
  return out;
}

export interface WorstCase {
  readonly input: Vec3;
  readonly expected: Vec3;
  readonly actual: Vec3;
  readonly dE: number;
}

export interface DeltaEReport {
  readonly n: number;
  readonly mean: number;
  readonly p50: number;
  readonly p95: number;
  readonly p99: number;
  readonly max: number;
  readonly byZone: { readonly shadows: number; readonly midtones: number; readonly highlights: number };
  readonly byHue: Record<string, number>;
  readonly outOfGamutPct: number;
  readonly worst: WorstCase;
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[idx];
}

const HUE_BUCKETS = 12;
const hueBucket = (lab: Lab): string => {
  const lch = labToLch(lab);
  if (lch.c < 1) return "neutral";
  const b = Math.min(HUE_BUCKETS - 1, Math.floor((lch.h / 360) * HUE_BUCKETS));
  return `${b * 30}-${b * 30 + 30}`;
};

export function validateLut(
  lut: Lut3D,
  fn: (c: Vec3) => Vec3,
  golden: readonly Vec3[],
  opts: { interp?: Interp; space?: "srgb" } = {}
): DeltaEReport {
  const interp = opts.interp ?? "tetrahedral";
  const space = opts.space ?? "srgb";

  const all: number[] = [];
  const shadows: number[] = [];
  const midtones: number[] = [];
  const highlights: number[] = [];
  const byHue: Record<string, number[]> = {};
  let outOfGamut = 0;
  let worst: WorstCase = { input: [0, 0, 0], expected: [0, 0, 0], actual: [0, 0, 0], dE: -1 };

  for (const input of golden) {
    const expected = fn(input);
    const actual = applyLut(lut, input, interp);
    const dE = deltaE2000(rgbToLab(expected, space), rgbToLab(actual, space));

    all.push(dE);
    if (!isInGamut(expected, 1e-3)) outOfGamut++;

    const zone = rgbToLab(input, space).l;
    if (zone < 33.33) shadows.push(dE);
    else if (zone < 66.66) midtones.push(dE);
    else highlights.push(dE);

    const hb = hueBucket(rgbToLab(expected, space));
    (byHue[hb] ??= []).push(dE);

    if (dE > worst.dE) worst = { input, expected, actual, dE };
  }

  const sorted = [...all].sort((a, b) => a - b);
  const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
  const byHueMean: Record<string, number> = {};
  for (const [k, v] of Object.entries(byHue)) byHueMean[k] = avg(v);

  return {
    n: all.length,
    mean: avg(all),
    p50: percentile(sorted, 50),
    p95: percentile(sorted, 95),
    p99: percentile(sorted, 99),
    max: sorted.length ? sorted[sorted.length - 1] : 0,
    byZone: {
      shadows: avg(shadows),
      midtones: avg(midtones),
      highlights: avg(highlights),
    },
    byHue: byHueMean,
    outOfGamutPct: (outOfGamut / all.length) * 100,
    worst,
  };
}

// --- Budgets (CI gates) ------------------------------------------------------

export interface Budget {
  readonly name: string;
  readonly meanMax: number;
  readonly p95Max: number;
  /**
   * Tail gate. We gate on p99, NOT on max: the maximum ΔE is dominated by a
   * handful of colors sitting on the gamut-boundary kink, so it moves by 5x+
   * when the golden set is reseeded (measured). A gate that flips on the sample
   * set is not a gate. Max is still reported, as a diagnostic.
   */
  readonly p99Max: number;
  readonly minCoverage?: number; // % of golden colors expected in-gamut
}

export const BUDGETS: Record<string, Budget> = {
  draft: { name: "draft", meanMax: 1.0, p95Max: 3.0, p99Max: 6.0 },
  cinema: { name: "cinema", meanMax: 0.5, p95Max: 1.5, p99Max: 3.0 },
  broadcast: { name: "broadcast", meanMax: 0.3, p95Max: 1.0, p99Max: 2.0 },
};

export interface BudgetResult {
  readonly pass: boolean;
  readonly failures: string[];
  readonly checks: { readonly name: string; readonly measured: number; readonly limit: number; readonly pass: boolean }[];
}

export function checkBudget(report: DeltaEReport, budget: Budget): BudgetResult {
  const checks = [
    { name: "mean ΔE00", measured: report.mean, limit: budget.meanMax, pass: report.mean <= budget.meanMax },
    { name: "p95 ΔE00", measured: report.p95, limit: budget.p95Max, pass: report.p95 <= budget.p95Max },
    { name: "p99 ΔE00", measured: report.p99, limit: budget.p99Max, pass: report.p99 <= budget.p99Max },
  ];
  if (budget.minCoverage !== undefined) {
    checks.push({
      name: "coverage %",
      measured: 100 - report.outOfGamutPct,
      limit: budget.minCoverage,
      pass: 100 - report.outOfGamutPct >= budget.minCoverage,
    });
  }
  const failures = checks.filter((c) => !c.pass).map((c) => `${c.name}=${c.measured.toFixed(3)} > ${c.limit}`);
  return { pass: failures.length === 0, failures, checks };
}

/** CSV report — the artifact a client/pipeline can diff and archive. */
export function reportToCsv(report: DeltaEReport, meta: Record<string, string | number>): string {
  const rows: string[] = [];
  rows.push("metric,value");
  for (const [k, v] of Object.entries(meta)) rows.push(`${k},${v}`);
  rows.push(`mean_dE2000,${report.mean.toFixed(4)}`);
  rows.push(`p50_dE2000,${report.p50.toFixed(4)}`);
  rows.push(`p95_dE2000,${report.p95.toFixed(4)}`);
  rows.push(`p99_dE2000,${report.p99.toFixed(4)}`);
  rows.push(`max_dE2000,${report.max.toFixed(4)}`);
  rows.push(`outOfGamut_pct,${report.outOfGamutPct.toFixed(2)}`);
  rows.push(`zone_shadows,${report.byZone.shadows.toFixed(4)}`);
  rows.push(`zone_midtones,${report.byZone.midtones.toFixed(4)}`);
  rows.push(`zone_highlights,${report.byZone.highlights.toFixed(4)}`);
  rows.push("");
  rows.push("hue_bucket,mean_dE2000");
  for (const [k, v] of Object.entries(report.byHue)) rows.push(`${k},${v.toFixed(4)}`);
  rows.push("");
  rows.push("worst_case_input_r,worst_case_input_g,worst_case_input_b,expected_r,expected_g,expected_b,actual_r,actual_g,actual_b,dE2000");
  const w = report.worst;
  rows.push([...w.input, ...w.expected, ...w.actual, w.dE.toFixed(4)].join(","));
  return rows.join("\n") + "\n";
}
