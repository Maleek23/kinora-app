/**
 * Find the look: which Kinora look turns a before into an after.
 *
 *   npm run test:client
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { CLOSE, EXACT, FIND_SIZE, aspectGap, findLook, lookParams, pairScore, samplePair, sameColour, verdictOf, type FindPixels } from "./findlook";
import { LOOKS, bakeLut, lutPixels, srgbToLab } from "./pipeline";

/** A small test frame: hue across, lightness down, a skin-tone block and a grey ramp. */
function frame(w = 64, h = 48): FindPixels {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4, t = x / (w - 1), v = 0.08 + 0.86 * (1 - y / (h - 1));
    let r: number, g: number, b: number;
    if (x < 10) { r = g = b = v; } // grey ramp
    else if (x > 50 && y > 14 && y < 34) { r = 0.55 * v + 0.2; g = 0.38 * v + 0.12; b = 0.3 * v + 0.08; } // skin
    else {
      const hh = t * 6, k = hh - Math.floor(hh), s = 0.55;
      const rgb = [[1, k, 0], [1 - k, 1, 0], [0, 1, k], [0, 1 - k, 1], [k, 0, 1], [1, 0, 1 - k]][Math.floor(hh) % 6];
      [r, g, b] = rgb.map(c => v * (1 - s + s * c));
    }
    data[i] = r * 255; data[i + 1] = g * 255; data[i + 2] = b * 255; data[i + 3] = 255;
  }
  return { data, width: w, height: h };
}
const through = (px: FindPixels, id: string): FindPixels =>
  ({ ...px, data: lutPixels(px.data, { size: 33, data: bakeLut(lookParams(id), null, 33), title: id }) });

/** What a phone screenshot does: brighter, noisy, and a caption over part of the frame. */
function screenshot(px: FindPixels): FindPixels {
  const d = new Uint8ClampedArray(px.data);
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 12;
  for (let i = 0; i < d.length; i += 4) for (let c = 0; c < 3; c++) d[i + c] = d[i + c] * 1.08 + rnd();
  for (let y = 20; y < 26; y++) for (let x = 8; x < 56; x++) { const i = (y * px.width + x) * 4; d[i] = d[i + 1] = d[i + 2] = 255; }
  return { ...px, data: d };
}

const others = LOOKS.filter((_, k) => k % 6 === 0).map(l => l.id);

test("a clean export of a Kinora look is found first, as an exact match", async () => {
  const before = frame(), after = through(before, "style-y2k-flash");
  const m = await findLook(before, after);
  assert.equal(m.length, LOOKS.length);
  assert.equal(m[0].id, "style-y2k-flash");
  assert.ok(m[0].score < EXACT, `score ${m[0].score}`);
  assert.equal(verdictOf(m[0].score), "exact");
  assert.ok(m[1].score > m[0].score + 1, "the next look is clearly further away");
});

test("a screenshot of the export still finds the look", async () => {
  const before = frame();
  for (const id of ["film-500t", "film-p400", "film-m400"]) {
    const m = await findLook(before, screenshot(through(before, id)), undefined, { ids: [id, ...others] });
    const top = [m[0], ...sameColour(m)].map(x => x.id);
    assert.ok(top.includes(id), `${id}: got ${m[0].id} (${m[0].score.toFixed(2)})`);
    assert.ok(m[0].score < CLOSE, `${id}: score ${m[0].score}`);
  }
});

test("a grade that isn't a Kinora look is reported as only the nearest", async () => {
  const before = frame();
  const d = new Uint8ClampedArray(before.data);
  for (let i = 0; i < d.length; i += 4) { const r = d[i]; d[i] = d[i + 2]; d[i + 2] = r; } // swap red and blue
  const m = await findLook(before, { ...before, data: d }, undefined, { ids: others });
  assert.equal(verdictOf(m[0].score), "nearest", `score ${m[0].score}`);
});

test("a brighter copy of the same colours scores near zero", () => {
  const px = frame();
  const { strip, afterLab } = samplePair(px, px);
  assert.ok(pairScore(strip.data, afterLab) < 0.01);
  const bright = afterLab.map(([l, a, b]) => [Math.min(100, l + 6), a, b] as [number, number, number]);
  assert.ok(pairScore(strip.data, bright) < 1, "lightness is lined up before comparing");
  assert.ok(srgbToLab([0.5, 0.5, 0.5])[0] > 50);
});

test("frames must match in size; aspect gap measures the framing", () => {
  const a = frame(64, 48), b = frame(48, 64);
  assert.throws(() => samplePair(a, b));
  assert.equal(aspectGap(a, a), 0);
  assert.ok(aspectGap(a, b) > 0.5);
  assert.equal(FIND_SIZE, 17);
});
