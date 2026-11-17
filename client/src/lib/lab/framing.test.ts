/**
 * Crop framing, straighten zoom and the histogram.
 *
 *   npm run test:client
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { cropRect, orientFor } from "./pipeline";
import { orientZoom, tileSourceRect, type RenderState } from "./renderer";
import { histogramOf } from "./histogram";
import { DEFAULT_PARAMS, type LabParams } from "./pipeline";
import { recipePatch } from "./recipecode";

const near = (a: number, b: number, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${a} vs ${b}`);

test("no framing is the whole picture; an aspect alone is the centred crop", () => {
  assert.deepEqual(cropRect({ aspect: "original" }, 4000, 3000), [0, 0, 1, 1]);
  const c = cropRect({ aspect: "1:1" }, 4000, 3000);
  near(c[2], 0.75); near(c[3], 1); near(c[0], 0.125); near(c[1], 0);
});

test("zoom shrinks the crop and the centre is kept inside the picture", () => {
  const c = cropRect({ aspect: "1:1", cropZoom: 2, cropX: 0.99, cropY: 0.01 }, 4000, 3000);
  near(c[2], 0.375); near(c[3], 0.5);
  near(c[0] + c[2], 1); near(c[1], 0); // pushed back to the edges
});

test("turn swaps the aspect (4:5 becomes 5:4)", () => {
  const a = cropRect({ aspect: "4:5" }, 3000, 3000), b = cropRect({ aspect: "4:5", cropTurn: true }, 3000, 3000);
  near(a[2] / a[3], 0.8); near(b[2] / b[3], 1.25);
});

test("straighten zoom hides the corners and is 1 when level", () => {
  near(orientZoom(0, 1600, 900), 1);
  const a = (5 * Math.PI) / 180, z = orientZoom(a, 1600, 900);
  assert.ok(z > 1 && z < 1.2, `zoom ${z}`);
  // The rotated, zoomed frame's corners stay within the unrotated frame
  for (const [x, y] of [[-800, -450], [800, -450], [-800, 450], [800, 450]]) {
    const rx = (Math.cos(a) * x - Math.sin(a) * y) / z, ry = (Math.sin(a) * x + Math.cos(a) * y) / z;
    assert.ok(Math.abs(rx) <= 800 + 1e-6 && Math.abs(ry) <= 450 + 1e-6, `corner ${rx},${ry}`);
  }
  assert.equal(orientFor({}), undefined);
  assert.deepEqual(orientFor({ flipH: true }), [0, -1, 1]);
});

test("tiled export reads every source pixel a straightened tile needs", () => {
  const base = { grain: 0, grainSize: 1, halation: 0, halationRadius: 0.5, crop: [0, 0, 1, 1], device: null, seed: 1 } as RenderState;
  const tile = { x: 0, y: 0, w: 400, h: 300 };
  const flat = tileSourceRect(base, 1600, 1200, 1600, 1200, tile);
  const tilted = tileSourceRect({ ...base, orient: [(8 * Math.PI) / 180, 1, 1] }, 1600, 1200, 1600, 1200, tile);
  // A corner tile of a tilted frame reaches into different source pixels, so its rect must differ
  assert.notDeepEqual(flat, tilted);
});

test("framing belongs to the photo: applying a recipe keeps the photo's crop and straighten", () => {
  const cur = { ...DEFAULT_PARAMS, aspect: "1:1", cropZoom: 2, straighten: 3, flipH: true } as LabParams;
  const patch = recipePatch(cur, { ...DEFAULT_PARAMS, aspect: "16:9", straighten: -5 } as LabParams);
  assert.equal(patch.aspect, "1:1"); assert.equal(patch.cropZoom, 2); assert.equal(patch.straighten, 3); assert.equal(patch.flipH, true);
});

test("histogram: a grey picture peaks in the middle bin and does not clip", () => {
  const d = new Uint8ClampedArray(4 * 100).fill(128);
  const h = histogramOf(d);
  assert.equal(h.l[32], 1); assert.equal(h.clipHi, 0); assert.equal(h.clipLo, 0);
});
