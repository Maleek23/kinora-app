import { test } from "node:test";
import assert from "node:assert/strict";
import { transform, rgbToLab, labToRgb, rgbToXyzMatrix, PRIMARIES, D65, adaptationMatrix, type SpaceId } from "../src/spaces.ts";
import type { Vec3 } from "../src/math.ts";

test("derived sRGB->XYZ matrix matches the published IEC 61966-2-1 matrix", () => {
  const m = rgbToXyzMatrix(PRIMARIES.srgb);
  const expected = [
    0.4123908, 0.3575843, 0.1804808,
    0.2126390, 0.7151687, 0.0721923,
    0.0193308, 0.1191948, 0.9505322,
  ];
  for (let i = 0; i < 9; i++) {
    assert.ok(Math.abs(m[i] - expected[i]) < 1e-5, `matrix[${i}] ${m[i]} != ${expected[i]}`);
  }
});

test("white point maps to white in every space (identity through XYZ)", () => {
  for (const id of Object.keys(PRIMARIES) as SpaceId[]) {
    // encoded white = 1,1,1 for all our spaces
    const xyz = rgbToXyzMatrix(PRIMARIES[id]);
    const w = [
      xyz[0] + xyz[1] + xyz[2],
      xyz[3] + xyz[4] + xyz[5],
      xyz[6] + xyz[7] + xyz[8],
    ];
    const p = PRIMARIES[id].white;
    const Xn = p.x / p.y;
    const Zn = (1 - p.x - p.y) / p.y;
    assert.ok(Math.abs(w[0] / w[1] - Xn) < 1e-6, `${id}: X/Y ${w[0] / w[1]} != ${Xn}`);
    assert.ok(Math.abs(w[2] / w[1] - Zn) < 1e-6, `${id}: Z/Y ${w[2] / w[1]} != ${Zn}`);
  }
});

test("adaptation from a white to itself is the identity", () => {
  const m = adaptationMatrix(D65, D65);
  const expected = [1, 0, 0, 0, 1, 0, 0, 0, 1];
  for (let i = 0; i < 9; i++) assert.ok(Math.abs(m[i] - expected[i]) < 1e-12);
});

test("srgb -> acescg -> srgb round-trips within 1e-9", () => {
  const pts: Vec3[] = [[0.2, 0.4, 0.6], [0.9, 0.1, 0.5], [0.5, 0.5, 0.5], [0.03, 0.87, 0.33]];
  for (const p of pts) {
    const aces = transform(p, "srgb", "acescg");
    const back = transform(aces, "acescg", "srgb");
    for (let c = 0; c < 3; c++) {
      assert.ok(Math.abs(back[c] - p[c]) < 1e-9, `roundtrip ${c}: ${back[c]} != ${p[c]}`);
    }
  }
});

test("srgb -> acescct -> srgb round-trips within 1e-9", () => {
  const pts: Vec3[] = [[0.2, 0.4, 0.6], [0.95, 0.05, 0.45], [0.18, 0.18, 0.18]];
  for (const p of pts) {
    const log = transform(p, "srgb", "acescct");
    const back = transform(log, "acescct", "srgb");
    for (let c = 0; c < 3; c++) {
      assert.ok(Math.abs(back[c] - p[c]) < 1e-9, `roundtrip ${c}: ${back[c]} != ${p[c]}`);
    }
  }
});

test("RGB <-> Lab round-trips within 1e-6 for in-gamut colors", () => {
  const pts: Vec3[] = [[0.2, 0.4, 0.6], [0.9, 0.1, 0.5], [0.5, 0.5, 0.5], [1, 0, 0], [0, 1, 0], [0, 0, 1], [1, 1, 1], [0, 0, 0]];
  for (const p of pts) {
    const lab = rgbToLab(p);
    const back = labToRgb(lab);
    for (let c = 0; c < 3; c++) {
      assert.ok(Math.abs(back[c] - p[c]) < 1e-6, `lab roundtrip ${c}: ${back[c]} != ${p[c]}`);
    }
  }
});

test("Lab white/black match the CIELAB definition", () => {
  const white = rgbToLab([1, 1, 1]);
  assert.ok(Math.abs(white.l - 100) < 1e-3, `white L=${white.l}`);
  assert.ok(Math.abs(white.a) < 1e-3 && Math.abs(white.b) < 1e-3, `white a/b=${white.a},${white.b}`);
  const black = rgbToLab([0, 0, 0]);
  assert.ok(Math.abs(black.l) < 1e-6, `black L=${black.l}`);
});
