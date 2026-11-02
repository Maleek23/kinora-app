import { test } from "node:test";
import assert from "node:assert/strict";
import { gamutMap, isInGamut } from "../src/lut.ts";
import { demoLook, type LookParams } from "../src/demo-look.ts";
import { rgbToLab, type Vec3 } from "../src/spaces.ts";
import { deltaE2000 } from "../src/ciede2000.ts";

const gentle: LookParams = { contrast: 1.10, saturation: 1.15, hueShiftDeg: -5, lift: 0.02 };

// Regression: an earlier gamut mapper reduced chroma only. For a color whose
// LIGHTNESS fell below 0 (which a contrast/toe op readily produces), no chroma
// was in gamut, so `best` stayed 0 and the color collapsed to pure black —
// a dE~17 discontinuity. This input used to map to [0,0,0].
const REGRESSION_INPUT: Vec3 = [0.193, 0.163, 0.306];

test("regression: sub-black input does not collapse to pure black", () => {
  const out = demoLook(REGRESSION_INPUT, gentle);
  assert.ok(Math.max(out[0], out[1], out[2]) > 0.05, `collapsed to near-black: [${out.join(", ")}]`);
  assert.ok(out.every((x) => x >= 0 && x <= 1), "output must be in [0,1]");
});

test("regression: demoLook is continuous at small steps (no jump)", () => {
  const base = demoLook(REGRESSION_INPUT, gentle);
  const baseLab = rgbToLab(base);
  for (const step of [1e-4, 1e-3]) {
    const p: number[] = [REGRESSION_INPUT[0] + step, REGRESSION_INPUT[1], REGRESSION_INPUT[2]];
    const moved = demoLook([p[0], p[1], p[2]], gentle);
    const dE = deltaE2000(baseLab, rgbToLab(moved));
    assert.ok(dE < 0.5, `step ${step} should move ΔE < 0.5, got ${dE}`);
  }
});

test("gamutMap always returns an in-gamut color", () => {
  const probes: Vec3[] = [
    [-0.2, 0.5, 1.4], [2.0, 0.5, -1.0], [0.5, 0.5, 0.5], [1.0, 1.0, 1.0],
    [-0.001, -0.001, -0.001], [0.0, 0.0, 0.0], [1.0, 0.0, 0.0],
  ];
  for (const p of probes) {
    const out = gamutMap(p);
    assert.ok(isInGamut(out, 1e-9), `gamutMap(${p.join(",")}) -> [${out.join(",")}] not in gamut`);
  }
});

test("gamutMap is a no-op for already-in-gamut colors", () => {
  for (const p of [[0.5, 0.5, 0.5], [1, 0, 0], [0.2, 0.8, 0.4]] as Vec3[]) {
    const out = gamutMap(p);
    for (let c = 0; c < 3; c++) assert.ok(Math.abs(out[c] - p[c]) < 1e-9);
  }
});
