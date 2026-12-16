import test from "node:test";
import assert from "node:assert/strict";
import { addFrame, alignFrames, finishMerge, levelFactors, lumaPlane, startMerge, type Level } from "./merge";

/** A textured test scene (smooth blobs plus fine detail), sampled with an offset. */
function scene(w: number, h: number, ox = 0, oy = 0, noise = 0, seed = 1): Uint8ClampedArray {
  let s = seed;
  const rnd = () => ((s = (s * 1103515245 + 12345) >>> 0) / 2 ** 32 - 0.5);
  const px = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const X = x + ox, Y = y + oy;
    const v = 128 + 60 * Math.sin(X / 23) * Math.cos(Y / 17) + 30 * Math.sin((X + 2 * Y) / 5) + 20 * Math.sign(Math.sin(X / 41 + Y / 29));
    const i = (y * w + x) * 4;
    px[i] = v + noise * rnd(); px[i + 1] = v * 0.9 + noise * rnd(); px[i + 2] = v * 0.8 + noise * rnd(); px[i + 3] = 255;
  }
  return px;
}

/** Box-shrunk luma copies, as the camera makes with a canvas. */
function levels(px: Uint8ClampedArray, w: number, h: number): Level[] {
  const full = lumaPlane(px, w, h);
  return levelFactors(w).map(f => {
    const sw = Math.floor(w / f), sh = Math.floor(h / f), d = new Float32Array(sw * sh);
    for (let y = 0; y < sh; y++) for (let x = 0; x < sw; x++) {
      let a = 0;
      for (let j = 0; j < f; j++) for (let i = 0; i < f; i++) a += full.d[(y * f + j) * w + x * f + i];
      d[y * sw + x] = a / (f * f);
    }
    return { plane: { d, w: sw, h: sh }, factor: f };
  });
}

test("merge: finds a handheld drift between burst frames", () => {
  const w = 960, h = 540;
  const ref = scene(w, h, 0, 0, 6, 1);
  for (const [dx, dy] of [[7, -4], [-19, 11], [0, 0], [33, -25]]) {
    const cur = scene(w, h, -dx, -dy, 6, 2); // cur(x + dx, y + dy) = ref(x, y)
    const s = alignFrames(levels(ref, w, h), levels(cur, w, h), ref, cur, w, h);
    assert.deepEqual([s.dx, s.dy], [dx, dy], `shift ${dx},${dy}`);
    assert.ok(s.err < 8, `aligned error ${s.err}`);
  }
});

test("merge: averages noise away and keeps the first frame where something moved", () => {
  const w = 200, h = 120;
  const ref = scene(w, h, 0, 0, 30, 1), m = startMerge(ref, w, h);
  for (let k = 2; k <= 6; k++) {
    const cur = scene(w, h, 0, 0, 30, k);
    // something walks through the corner in later frames
    for (let y = 0; y < 30; y++) for (let x = 0; x < 30; x++) { const i = (y * w + x) * 4; cur[i] = cur[i + 1] = cur[i + 2] = 255; }
    addFrame(m, ref, cur, w, h, 0, 0);
  }
  const out = new Uint8ClampedArray(w * h * 4);
  finishMerge(m, out);
  const clean = scene(w, h, 0, 0, 0, 1);
  let errRef = 0, errOut = 0, n = 0;
  for (let y = 40; y < h; y++) for (let x = 40; x < w; x++) {
    const i = (y * w + x) * 4;
    errRef += Math.abs(ref[i + 1] - clean[i + 1]); errOut += Math.abs(out[i + 1] - clean[i + 1]); n++;
  }
  assert.ok(errOut < errRef * 0.75, `noise ${errRef / n} → ${errOut / n}`);
  // the moved corner is the first frame's, not a ghost of the white block
  const i = (10 * w + 10) * 4;
  assert.equal(out[i], ref[i]);
});
