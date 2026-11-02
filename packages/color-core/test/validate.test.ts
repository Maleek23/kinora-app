import { test } from "node:test";
import assert from "node:assert/strict";
import { sampleLut, type Interp } from "../src/lut.ts";
import { goldenSet, validateLut, checkBudget, BUDGETS, reportToCsv } from "../src/validate.ts";
import { demoLook, identity } from "../src/demo-look.ts";

test("identity LUT validates to ~0 ΔE (the harness itself is sound)", () => {
  const lut = sampleLut(identity, 33);
  const r = validateLut(lut, identity, goldenSet(8, 42));
  assert.ok(r.max < 1e-9, `identity max ΔE should be ~0, got ${r.max}`);
});

test("demo look: report tetrahedral vs trilinear ΔE (no superiority claim)", () => {
  // Honest framing: tetrahedral's guarantees are exactness on grid nodes and
  // neutral-axis preservation (both tested in interp.test.ts). On *mean* ΔE for
  // a non-smooth, gamut-clipped transform the two are close and either can win.
  // The reason to ship tetrahedral is convention fidelity: Resolve/Flame apply
  // 3D LUTs tetrahedrally, so matching them makes preview == export.
  const golden = goldenSet(10, 1337);
  const results: Record<string, ReturnType<typeof validateLut>> = {};
  for (const interp of ["tetrahedral", "trilinear"] as Interp[]) {
    const lut = sampleLut(demoLook, 33);
    results[interp] = validateLut(lut, demoLook, golden, { interp });
  }
  const t = results.tetrahedral;
  const l = results.trilinear;
  console.log(
    `  33^3  tetra: mean=${t.mean.toFixed(3)} p95=${t.p95.toFixed(3)} max=${t.max.toFixed(3)}` +
    `  |  trilinear: mean=${l.mean.toFixed(3)} p95=${l.p95.toFixed(3)} max=${l.max.toFixed(3)}`
  );
  // Both must be sane; we do not assert which is smaller.
  assert.ok(t.mean > 0 && l.mean > 0);
});

test("demo look: error shrinks as grid size grows (sampling convergence)", () => {
  const golden = goldenSet(8, 7);
  const sizes = [17, 33, 65];
  const means: number[] = [];
  for (const n of sizes) {
    const lut = sampleLut(demoLook, n);
    const r = validateLut(lut, demoLook, golden);
    means.push(r.mean);
    console.log(`  ${n}^3 tetra: mean=${r.mean.toFixed(4)} p95=${r.p95.toFixed(4)} max=${r.max.toFixed(4)}`);
  }
  assert.ok(means[0] > means[1] && means[1] > means[2], `expected monotone decrease, got ${means.join(", ")}`);
});

test("budget gate reports pass/fail with reasons", () => {
  const lut = sampleLut(demoLook, 65);
  const r = validateLut(lut, demoLook, goldenSet(10, 1));
  const b = checkBudget(r, BUDGETS.cinema);
  console.log(`  budget 'cinema' -> ${b.pass ? "PASS" : "FAIL"} ${b.failures.join("; ")}`);
  assert.equal(typeof b.pass, "boolean");

  const csv = reportToCsv(r, { grid: 65, look: "demo", colorScienceVersion: "1.0.0" });
  assert.ok(csv.includes("mean_dE2000") && csv.includes("worst_case_input_r"));
});
