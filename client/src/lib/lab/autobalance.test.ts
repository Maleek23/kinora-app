import { test } from "node:test";
import assert from "node:assert/strict";
import { autoGain, describeAutoBalance, linearFromRgba, measureAutoBalance } from "./autobalance";
import { DEFAULT_PARAMS, PHOTO_KEYS, lookOnly, transform } from "./pipeline";

/** A linear-light scene: a spread of greys and some coloured objects, scaled and tinted. */
function scene(scale = 1, tint: [number, number, number] = [1, 1, 1], night = false): Float32Array {
  const n = 4000, out = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    let y = night ? (i % 10 === 0 ? 0.6 : 0.004 + (i % 7) * 0.002) : 0.03 + ((i * 37) % 100) / 100 * 0.75;
    let c: [number, number, number] = [y, y, y];
    if (i % 5 === 0) c = [y * 1.4, y * 0.8, y * 0.5]; // a few coloured things
    for (let k = 0; k < 3; k++) out[i * 3 + k] = c[k] * scale * tint[k];
  }
  return out;
}

test("a neutral, well exposed photo is left alone", () => {
  const m = measureAutoBalance(scene());
  assert.deepEqual(m.wb, [1, 1, 1]);
  assert.equal(m.ev, 0);
  assert.equal(autoGain(m, 1), undefined);
  assert.match(describeAutoBalance(m), /already balanced/);
});

test("a yellow indoor cast is eased half way, within limits", () => {
  const m = measureAutoBalance(scene(1, [1.25, 1.05, 0.7]));
  assert.ok(m.wb[2] > 1.05 && m.wb[0] < 1, `blue up, red down: ${m.wb}`);
  for (const g of m.wb) assert.ok(g > 0.85 && g < 1.16, `within limits: ${g}`);
  assert.match(describeAutoBalance(m), /cooled a warm cast/);
});

test("a dim daylight photo is brightened, a dark night shot is not", () => {
  const dim = measureAutoBalance(scene(0.35));
  assert.ok(dim.ev > 0.3 && dim.ev <= 0.7, `dim: ${dim.ev}`);
  const night = measureAutoBalance(scene(1, [1, 1, 1], true));
  assert.equal(night.ev, 0);
});

test("a very bright photo is darkened a little", () => {
  const m = measureAutoBalance(scene(1.6).map(v => Math.min(1, v)));
  assert.ok(m.ev < 0 && m.ev >= -0.6, `bright: ${m.ev}`);
});

test("strength scales the gain, 0 turns it off", () => {
  const m = measureAutoBalance(scene(0.35, [1.2, 1, 0.8]));
  assert.equal(autoGain(m, 0), undefined);
  const half = autoGain(m, 0.5)!, full = autoGain(m, 1)!;
  for (let k = 0; k < 3; k++) assert.ok(Math.abs(Math.log(half[k])) < Math.abs(Math.log(full[k])) + 1e-9);
});

test("auto balance belongs to the photo: never in a look or a LUT", () => {
  assert.ok((PHOTO_KEYS as readonly string[]).includes("autoBalance"));
  assert.ok((PHOTO_KEYS as readonly string[]).includes("autoGain"));
  const p = { ...DEFAULT_PARAMS, autoBalance: 1, autoGain: [1.1, 1, 0.9] as [number, number, number] };
  const l = lookOnly(p) as Record<string, unknown>;
  assert.equal(l.autoBalance, undefined);
  assert.equal(l.autoGain, undefined);
});

test("the gain changes the render", () => {
  const c: [number, number, number] = [0.5, 0.5, 0.5];
  const a = transform(c, DEFAULT_PARAMS, null), b = transform(c, { ...DEFAULT_PARAMS, autoGain: [1.1, 1, 0.9] }, null);
  assert.ok(b[0] > a[0] && b[2] < a[2]);
});

test("linear conversion from 8-bit pixels", () => {
  const lin = linearFromRgba([255, 0, 188, 255]);
  assert.equal(lin.length, 3);
  assert.ok(Math.abs(lin[0] - 1) < 1e-6 && lin[1] === 0 && Math.abs(lin[2] - 0.5) < 0.01);
});
