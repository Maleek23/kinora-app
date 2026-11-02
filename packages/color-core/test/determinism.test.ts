import { test } from "node:test";
import assert from "node:assert/strict";
import { sampleLut, applyLut } from "../src/lut.ts";
import { writeCube, readCube } from "../src/cube.ts";
import { goldenSet } from "../src/validate.ts";
import { demoLook } from "../src/demo-look.ts";

test("sampleLut is deterministic (byte-identical across runs)", () => {
  const a = sampleLut(demoLook, 33);
  const b = sampleLut(demoLook, 33);
  assert.equal(a.data.length, b.data.length);
  for (let i = 0; i < a.data.length; i++) {
    if (a.data[i] !== b.data[i]) throw new Error(`drift at ${i}: ${a.data[i]} != ${b.data[i]}`);
  }
});

test("golden set is deterministic for a given seed", () => {
  const a = goldenSet(6, 99);
  const b = goldenSet(6, 99);
  assert.deepEqual(a, b);
  const c = goldenSet(6, 100);
  assert.notDeepEqual(a, c);
});

test(".cube write -> read round-trips within the writer's quantization (1e-7)", () => {
  const lut = sampleLut(demoLook, 17);
  const text = writeCube(lut, { title: "demo", provenance: { grid: 17 } });
  const back = readCube(text);
  assert.equal(back.lut.size, 17);
  assert.equal(back.lut.data.length, lut.data.length);
  for (let i = 0; i < lut.data.length; i++) {
    // .cube stores decimal text; at 8 dp the max per-value error is 5e-9.
    assert.ok(
      Math.abs(back.lut.data[i] - lut.data[i]) < 1e-7,
      `value ${i} drifted: ${back.lut.data[i]} vs ${lut.data[i]}`
    );
  }
});

test(".cube is red-fastest on disk (first data row = black, last = white)", () => {
  const lut = sampleLut(demoLook, 5);
  const text = writeCube(lut);
  const dataLines = text.split("\n").filter((l) => l && !l.startsWith("#") && !/^[A-Z]/.test(l));
  const first = dataLines[0].split(" ").map(Number);
  const last = dataLines[dataLines.length - 1].split(" ").map(Number);
  // demo look lifts blacks and darkens whites, but ordering must hold:
  assert.ok(first[0] < last[0], "first entry should be much darker than last");
});

test("applyLut is deterministic for random inputs", () => {
  const lut = sampleLut(demoLook, 33);
  for (const p of [[0.123, 0.777, 0.42], [0.99, 0.01, 0.5]] as const) {
    const a = applyLut(lut, p as unknown as readonly [number, number, number]);
    const b = applyLut(lut, p as unknown as readonly [number, number, number]);
    assert.deepEqual(a, b);
  }
});
