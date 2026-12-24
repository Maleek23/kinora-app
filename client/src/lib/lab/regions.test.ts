import { test } from "node:test";
import assert from "node:assert/strict";
import { REGIONS, DEFAULT_REGION_OPTIONS, measureRegions, regionMatch, segment, type RegionMatchOptions } from "./regions";
import type { Pixels } from "./analyzer";

type RGB = [number, number, number];
const SKY: RGB = [110, 160, 220], SKIN: RGB = [200, 150, 120], HAIR: RGB = [30, 25, 25], GREEN: RGB = [70, 130, 60], GREY: RGB = [128, 126, 124];

/** A small scene: sky on top, a face with dark hair above it, grass along the bottom, grey elsewhere. */
function scene(tint: RGB = [0, 0, 0]): Pixels {
  const W = 120, H = 120, data = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let c = GREY;
    if (y < 30) c = SKY;
    else if (y >= 100) c = GREEN;
    else if (x >= 40 && x < 80 && y >= 36 && y < 48) c = HAIR;
    else if (x >= 40 && x < 80 && y >= 48 && y < 90) c = SKIN;
    const i = (y * W + x) * 4;
    for (let j = 0; j < 3; j++) data[i + j] = Math.min(255, Math.max(0, c[j] + tint[j]));
    data[i + 3] = 255;
  }
  return { data, width: W, height: H };
}
/** Mean absolute RGB difference over a box. */
function diff(a: Uint8ClampedArray, b: Uint8ClampedArray, x0 = 0, y0 = 0, x1 = 120, y1 = 120) {
  let s = 0, n = 0;
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
    const i = (y * 120 + x) * 4;
    for (let j = 0; j < 3; j++) s += Math.abs(a[i + j] - b[i + j]);
    n += 3;
  }
  return s / n;
}
const opts = (o: Partial<RegionMatchOptions> = {}): RegionMatchOptions => ({ ...DEFAULT_REGION_OPTIONS, amount: 1, ...o, regions: { ...DEFAULT_REGION_OPTIONS.regions, ...(o.regions ?? {}) } });
const setup = () => ({ photo: scene(), base: scene([20, 5, -15]), ref: measureRegions(scene([30, 10, -25])) });

test("finds sky, skin, hair and greenery where they are", () => {
  const { labels, w, h } = segment(scene());
  const at = (fx: number, fy: number) => REGIONS[labels[Math.floor(fy * h) * w + Math.floor(fx * w)]];
  assert.equal(at(0.5, 0.1), "sky");
  assert.equal(at(0.5, 0.6), "skin");
  assert.equal(at(0.5, 0.35), "hair");
  assert.equal(at(0.5, 0.95), "green");
  assert.equal(at(0.1, 0.6), "other");
  const p = measureRegions(scene());
  for (const r of REGIONS) assert.ok(p[r], `${r} measured`);
});

test("Amount 0 gives back the original photo exactly", () => {
  const { photo, base, ref } = setup();
  assert.equal(diff(regionMatch(photo, base, ref, opts({ amount: 0 })), photo.data), 0);
});

test("a larger Amount moves the photo further, step by step", () => {
  const { photo, base, ref } = setup();
  let last = -1;
  for (const amount of [0, 0.25, 0.5, 0.75, 1]) {
    const d = diff(regionMatch(photo, base, ref, opts({ amount })), photo.data);
    assert.ok(d >= last, `amount ${amount}: ${d} after ${last}`);
    last = d;
  }
  assert.ok(last > 2, "the full match changes the photo");
});

test("switching skin off keeps the face closer to the original", () => {
  const { photo, base, ref } = setup();
  const on = regionMatch(photo, base, ref, opts());
  const off = regionMatch(photo, base, ref, opts({ regions: { ...DEFAULT_REGION_OPTIONS.regions, skin: { on: false, strength: 1 } } }));
  const face = (d: Uint8ClampedArray) => diff(d, photo.data, 50, 58, 70, 80);
  assert.ok(face(off) < face(on) - 1, `skin off ${face(off)} vs on ${face(on)}`);
  assert.ok(diff(off, photo.data, 0, 0, 120, 25) > 2, "the sky still changes");
});

test("a region's strength scales its change", () => {
  const { photo, base, ref } = setup();
  const sky = (s: number) => diff(regionMatch(photo, base, ref, opts({ regions: { ...DEFAULT_REGION_OPTIONS.regions, sky: { on: true, strength: s } } })), photo.data, 0, 0, 120, 25);
  assert.ok(sky(0) < sky(0.5) && sky(0.5) < sky(1), `${sky(0)} ${sky(0.5)} ${sky(1)}`);
});

test("the same settings always give the same picture", () => {
  const { photo, base, ref } = setup();
  assert.equal(diff(regionMatch(photo, base, ref, opts()), regionMatch(photo, base, ref, opts())), 0);
});

test("skin never gets much more colour than it had", () => {
  const photo = scene(), base = scene([60, 10, -40]), ref = measureRegions(scene([70, 15, -50]));
  const out = regionMatch(photo, base, ref, opts());
  const i = (70 * 120 + 60) * 4;
  const sat = (r: number, g: number, b: number) => Math.max(r, g, b) - Math.min(r, g, b);
  const before = sat(photo.data[i], photo.data[i + 1], photo.data[i + 2]);
  const after = sat(out[i], out[i + 1], out[i + 2]);
  assert.ok(after <= before * 1.35, `skin colour held back: ${before} -> ${after}`);
});
