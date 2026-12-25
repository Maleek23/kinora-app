import { test } from "node:test";
import assert from "node:assert/strict";
import { TEMPLATES, quadCells, templateProblems } from "./templates";
import { clipLengths, crushLut, driftAt, lowLightGain, posterTime, videoSeconds } from "./templatevideo";

test("video templates run a postable length and their poster falls inside", () => {
  for (const t of TEMPLATES.filter(t => t.video && !t.clips)) for (let n = t.photos[0]; n <= t.photos[1]; n++) {
    const s = videoSeconds(t, n);
    assert.ok(s >= 4 && s <= 15, `${t.id} n=${n}: ${s}s`);
    assert.ok(posterTime(t, n) > 0 && posterTime(t, n) < s, `${t.id} n=${n} poster`);
  }
});

test("a video flag that doesn't match the layout is caught", () => {
  const t = TEMPLATES.find(t => t.id === "four-up")!;
  assert.ok(templateProblems([{ ...t, video: true }]).some(m => m.includes("video flag")));
});

test("clips share 20 seconds, short ones passing on what they don't use", () => {
  assert.deepEqual(clipLengths([30]), [20]);
  assert.deepEqual(clipLengths([3, 4]), [3, 4]);
  const l = clipLengths([2, 30, 30]);
  assert.equal(l[0], 2); assert.ok(Math.abs(l[1] - 9) < 1e-9 && Math.abs(l[2] - 9) < 1e-9);
  assert.ok(Math.abs(clipLengths([10, 12, 14, 9, 11, 30]).reduce((a, b) => a + b) - 20) < 1e-9);
});

test("the white balance stays gentle, drifts slowly and jumps at a cut", () => {
  let jump = 0;
  for (let c = 0; c < 6; c++) for (let i = 0; i < 600; i++) {
    const [r, g, b] = driftAt(i / 30, c), [r2, g2] = driftAt((i + 1) / 30, c);
    assert.ok(Math.max(r, g, b) <= 1 + 1e-9);
    assert.ok(r / g > 0.93 && r / g < 1.11, `r/g ${r / g}`);
    assert.ok(b / g > 1 && b / g < 1.18, `b/g ${b / g}`);
    assert.ok(Math.abs(r2 / g2 - r / g) < 0.01, "no flicker");
    if (!i && c) { const p = driftAt(0, c - 1); jump = Math.max(jump, Math.abs(p[2] / p[1] - b / g)); }
  }
  assert.ok(jump > 0.02);
});

test("low light darkens bright clips and leaves dark ones alone", () => {
  assert.equal(lowLightGain(98), 1);
  assert.ok(lowLightGain(240) < 0.6);
  const [k, m, w] = crushLut(new Float32Array([0.02, 0.5, 1]));
  assert.equal(k, 0); assert.ok(m < 0.5); assert.ok(Math.abs(w - 1) < 1e-6);
});

test("two to four photos fill a tall frame", () => {
  for (const n of [2, 3, 4]) {
    const cells = quadCells(n, 1080, 1920, 6);
    assert.equal(cells.length, n);
    assert.ok(cells.reduce((a, c) => a + c.w * c.h, 0) > 1080 * 1920 * 0.98, `n=${n}`);
  }
});
