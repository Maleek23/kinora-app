import { test } from "node:test";
import assert from "node:assert/strict";
import { sampleLut, applyLut, lutIndex } from "../src/lut.ts";
import type { Vec3 } from "../src/math.ts";

const ID = (c: Vec3): Vec3 => [c[0], c[1], c[2]];

test("red-fastest indexing is contiguous and matches spec layout", () => {
  const N = 4;
  // r varies fastest
  assert.equal(lutIndex(N, 0, 0, 0), 0);
  assert.equal(lutIndex(N, 1, 0, 0), 3);
  assert.equal(lutIndex(N, 0, 1, 0), 3 * N);
  assert.equal(lutIndex(N, 0, 0, 1), 3 * N * N);
  assert.equal(lutIndex(N, N - 1, N - 1, N - 1), (N * N * N - 1) * 3);
});

test("tetrahedral interpolation is EXACT at grid nodes", () => {
  const N = 5;
  const lut = sampleLut(ID, N);
  let worst = 0;
  for (let b = 0; b < N; b++) {
    for (let g = 0; g < N; g++) {
      for (let r = 0; r < N; r++) {
        const node: Vec3 = [r / (N - 1), g / (N - 1), b / (N - 1)];
        const got = applyLut(lut, node, "tetrahedral");
        for (let c = 0; c < 3; c++) worst = Math.max(worst, Math.abs(got[c] - node[c]));
      }
    }
  }
  assert.ok(worst < 1e-12, `tetrahedral not exact at nodes: worst=${worst}`);
});

test("identity LUT preserves arbitrary colors to 1e-12 (both interps)", () => {
  const lut = sampleLut(ID, 33);
  const pts: Vec3[] = [[0.123, 0.456, 0.789], [0.5, 0.25, 0.75], [0.01, 0.99, 0.5]];
  for (const interp of ["tetrahedral", "trilinear"] as const) {
    for (const p of pts) {
      const got = applyLut(lut, p, interp);
      for (let c = 0; c < 3; c++) {
        assert.ok(Math.abs(got[c] - p[c]) < 1e-12, `${interp} identity drift ${got[c]} != ${p[c]}`);
      }
    }
  }
});

test("tetrahedral preserves the neutral axis; trilinear casts on grays", () => {
  // The discriminating case must be NON-SEPARABLE. A transform that is a sum of
  // per-axis functions (even a nonlinear gamma) is reproduced EXACTLY by
  // trilinear along the diagonal, so it cannot reveal a neutral cast — an
  // earlier version of this test used such a transform and silently passed for
  // both interpolants. We need a term coupling two channels nonlinearly:
  // (g - b)^2, which is zero for every neutral color.
  const beta = 1.0;
  const coupledNonlinear = (c: Vec3): Vec3 => {
    const [r, gg, b] = c;
    const t = beta * (gg - b) * (gg - b); // vanishes on the neutral axis
    return [r + t, gg, b - t];
  };
  const N = 17;
  const lut = sampleLut(coupledNonlinear, N);

  // neutral points strictly between grid nodes
  const neutral: Vec3[] = [];
  for (let i = 0; i < N - 1; i++) {
    const t = (i + 0.5) / (N - 1);
    neutral.push([t, t, t]);
  }

  let triDrift = 0;
  let tetDrift = 0;
  for (const n of neutral) {
    const t = applyLut(lut, n, "trilinear");
    const q = applyLut(lut, n, "tetrahedral");
    triDrift = Math.max(triDrift, Math.max(...t) - Math.min(...t));
    tetDrift = Math.max(tetDrift, Math.max(...q) - Math.min(...q));
  }
  console.log(`  neutral-axis channel spread: tetrahedral=${tetDrift.toExponential(2)}  trilinear=${triDrift.toExponential(2)}`);
  assert.ok(tetDrift < 1e-12, `tetrahedral must not cast on grays, spread=${tetDrift}`);
  assert.ok(triDrift > 1e-3, `expected trilinear to visibly cast on grays, spread=${triDrift}`);
});
