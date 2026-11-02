/**
 * Replication test: can the engine reproduce an arbitrary grade from a
 * before/after frame pair?
 *
 *   1. Synthesise a training scene and a DIFFERENT held-out scene.
 *   2. Apply a known grade (a pure function) to both.
 *   3. Solve a LUT from the training pair only - the app's pair workflow.
 *   4. Round-trip that LUT through .cube text, the artefact a user downloads.
 *   5. Score it on the held-out scene: how much of the grade survived?
 *
 * Headline number is "reproduced" = 1 - residualΔE00 / gradeΔE00, where
 * gradeΔE00 is how far the grade moves a colour and residualΔE00 is what the
 * LUT got wrong. 100% means the LUT reproduces the grade exactly on frames it
 * never saw. Negative means it made things worse than doing nothing.
 *
 * Run:  esbuild --bundle --platform=node --packages=external --format=esm
 *       --outfile=<tmp>.mjs scripts/replication-test.ts && node <tmp>.mjs
 */

import sharp from "sharp";
import path from "node:path";
import { generatePairedLUT } from "../server/features/lut/paired";
import { generateLUT } from "../server/features/lut/generator";
import { readCube, applyLut, deltaE2000, rgbToLab, type Vec3, type Lut3D } from "../packages/color-core/src/index";

const W = 512;
const H = 512;

type RGB = [number, number, number];

// --- deterministic helpers --------------------------------------------------

const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);
const luma = (r: number, g: number, b: number) => 0.2126 * r + 0.7152 * g + 0.0722 * b;

function lcg(seed: number) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}

function hsv(h: number, s: number, v: number): RGB {
  h = ((h % 360) + 360) % 360;
  const c = v * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = v - c;
  let r = 0, g = 0, b = 0;
  if (h < 60) [r, g, b] = [c, x, 0];
  else if (h < 120) [r, g, b] = [x, c, 0];
  else if (h < 180) [r, g, b] = [0, c, x];
  else if (h < 240) [r, g, b] = [0, x, c];
  else if (h < 300) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];
  return [r + m, g + m, b + m];
}

// --- scenes -----------------------------------------------------------------

/**
 * Training scene: neutral wedge, saturated hue sweep, patch grid.
 * Broad but structured - covers neutrals well, as a real frame would.
 */
function sceneTraining(): Float64Array {
  const px = new Float64Array(W * H * 3);
  const rnd = lcg(1337);
  const PATCHES: RGB[] = [
    [0.86, 0.66, 0.52], [0.62, 0.42, 0.32], [0.94, 0.78, 0.66],
    [0.42, 0.58, 0.78], [0.62, 0.78, 0.92], [0.24, 0.42, 0.22],
    [0.55, 0.24, 0.20], [0.90, 0.85, 0.72], [0.18, 0.18, 0.20],
  ];
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const u = x / (W - 1);
      const v = y / (H - 1);
      let c: RGB;
      if (v < 1 / 3) {
        const step = Math.floor(u * 16) / 15;           // 16-step neutral wedge
        const gain = 0.35 + 0.65 * (v * 3);
        c = [step * gain, step * gain, step * gain];
      } else if (v < 2 / 3) {
        const hue = u * 360;                            // saturated hue sweep
        const val = 0.45 + 0.5 * ((v - 1 / 3) * 3);
        c = hsv(hue, 0.9, val);
      } else {
        const i = (Math.floor(v * 3 * 3) * 3 + Math.floor(u * 3)) % PATCHES.length;
        c = PATCHES[i];
      }
      const n = (rnd() - 0.5) * 0.006;                  // deterministic dither
      const o = (y * W + x) * 3;
      px[o] = clamp01(c[0] + n);
      px[o + 1] = clamp01(c[1] + n);
      px[o + 2] = clamp01(c[2] + n);
    }
  }
  return px;
}

/** Held-out scene: hue wheel + neutral band. Deliberately different geometry. */
function sceneHeldOut(): Float64Array {
  const px = new Float64Array(W * H * 3);
  const rnd = lcg(90210);
  const cx = W / 2;
  const cy = H / 2;
  const maxR = Math.min(W, H) / 2;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const o = (y * W + x) * 3;
      let c: RGB;
      if (y > H * 0.82) {
        c = [x / (W - 1), x / (W - 1), x / (W - 1)];    // neutral band
      } else {
        const dx = x - cx;
        const dy = y - cy;
        const rad = Math.sqrt(dx * dx + dy * dy) / maxR;
        const ang = (Math.atan2(dy, dx) * 180) / Math.PI;
        c = hsv(ang, clamp01(rad * 1.35), 0.95 - 0.35 * clamp01(rad));
      }
      const n = (rnd() - 0.5) * 0.006;
      px[o] = clamp01(c[0] + n);
      px[o + 1] = clamp01(c[1] + n);
      px[o + 2] = clamp01(c[2] + n);
    }
  }
  return px;
}

function toPng(px: Float64Array, w = W, h = H): Promise<Buffer> {
  const bytes = Buffer.alloc(px.length);
  for (let i = 0; i < px.length; i++) bytes[i] = Math.round(clamp01(px[i]) * 255);
  return sharp(bytes, { raw: { width: w, height: h, channels: 3 } }).png().toBuffer();
}

/**
 * Natural-ish scene: clustered, moderate saturation - the way real footage
 * occupies the colour cube (sky, terrain, skin, shadow, neutral).
 * Different seeds give genuinely different layouts.
 */
function sceneNatural(w: number, h: number, seed: number): Float64Array {
  const px = new Float64Array(w * h * 3);
  const rnd = lcg(seed);
  const p1 = (seed % 97) / 97;
  const p2 = (seed % 53) / 53;
  for (let y = 0; y < h; y++) {
    const v = y / (h - 1);
    for (let x = 0; x < w; x++) {
      const u = x / (w - 1);
      const cloud = 0.5 + 0.5 * Math.sin(u * 6.1 + v * 2.3 + p1 * 6.28);
      const terrain = 0.5 + 0.5 * Math.sin(u * 3.7 - v * 5.1 + p2 * 6.28);
      let c: RGB;
      if (v < 0.45) {
        const t = v / 0.45;                                    // sky
        c = [0.45 + 0.35 * t + 0.06 * cloud, 0.60 + 0.30 * t + 0.05 * cloud, 0.82 + 0.15 * t + 0.03 * cloud];
      } else if (v < 0.62) {
        c = [0.62 + 0.18 * terrain, 0.56 + 0.16 * terrain, 0.30 + 0.10 * terrain]; // ground
      } else if (v < 0.80) {
        c = [0.78 - 0.10 * terrain, 0.60 - 0.08 * terrain, 0.48 - 0.06 * terrain]; // skin/midtone
      } else {
        c = [0.10 + 0.05 * terrain, 0.13 + 0.05 * terrain, 0.12 + 0.06 * terrain]; // shadow
      }
      const n = (rnd() - 0.5) * 0.02;
      const o = (y * w + x) * 3;
      px[o] = clamp01(c[0] + n);
      px[o + 1] = clamp01(c[1] + n);
      px[o + 2] = clamp01(c[2] + n);
    }
  }
  return px;
}

function mapScene(px: Float64Array, f: (c: RGB) => RGB): Float64Array {
  const out = new Float64Array(px.length);
  for (let i = 0; i < px.length; i += 3) {
    const c = f([px[i], px[i + 1], px[i + 2]]);
    out[i] = c[0];
    out[i + 1] = c[1];
    out[i + 2] = c[2];
  }
  return out;
}

// --- grades -----------------------------------------------------------------

const contrast = (x: number, k: number) => 0.5 + (x - 0.5) * k;
const saturate = ([r, g, b]: RGB, k: number): RGB => {
  const l = luma(r, g, b);
  return [l + (r - l) * k, l + (g - l) * k, l + (b - l) * k];
};
const finish = (c: RGB): RGB => [clamp01(c[0]), clamp01(c[1]), clamp01(c[2])];

/** Warm golden highlights, teal shadows, punchy. The "California" look. */
function california([r, g, b]: RGB): RGB {
  const l = luma(r, g, b);
  const hi = l * l;
  const lo = (1 - l) * (1 - l);
  let R = r + 0.055 * hi - 0.018 * lo;
  let G = g + 0.016 * hi + 0.010 * lo;
  let B = b - 0.080 * hi + 0.072 * lo;
  R = contrast(R, 1.16);
  G = contrast(G, 1.16);
  B = contrast(B, 1.16);
  return finish(saturate([R, G, B], 1.18));
}

/** Portrait film emulation: lifted blacks, warm balance, soft highlights. */
function portra([r, g, b]: RGB): RGB {
  const lift = (x: number) => 0.022 + 0.952 * x;
  let R = lift(r) * 1.045;
  let G = lift(g) * 1.005;
  let B = lift(b) * 0.952;
  const soft = (x: number) => 1 - Math.pow(1 - clamp01(x), 1.12);
  R = soft(R);
  G = soft(G);
  B = soft(B);
  return finish(saturate([R, G, B], 0.93));
}

/** Blockbuster split-tone: warm highlights, cyan shadows, strong saturation. */
function tealOrange([r, g, b]: RGB): RGB {
  const l = luma(r, g, b);
  const w = l - 0.5;
  const up = Math.max(0, w);
  const dn = Math.max(0, -w);
  let R = r + 0.060 * up - 0.030 * dn;
  let G = g + 0.020 * up + 0.005 * dn;
  let B = b - 0.070 * up + 0.075 * dn;
  return finish(saturate([R, G, B], 1.22));
}

/** Bleach bypass: luma overlay, heavy desaturation, crushed containment. */
function bleachBypass([r, g, b]: RGB): RGB {
  const l = luma(r, g, b);
  const ov = (x: number) => (x < 0.5 ? 2 * x * l : 1 - 2 * (1 - x) * (1 - l));
  return finish(saturate([ov(r), ov(g), ov(b)], 0.55));
}

/** Cross-process: near-linear channel mixing plus a gamma shift. */
function crossProcess([r, g, b]: RGB): RGB {
  let R = 1.08 * r - 0.05 * g - 0.03 * b;
  let G = -0.02 * r + 1.05 * g - 0.01 * b;
  let B = 0.03 * r - 0.09 * g + 1.06 * b;
  R = Math.pow(clamp01(R), 0.95);
  G = Math.pow(clamp01(G), 1.0);
  B = Math.pow(clamp01(B), 1.08);
  return finish([R, G, B]);
}

/** Extreme control: hard hue rotate + heavy crush. Where it should break. */
function extremeHypo([r, g, b]: RGB): RGB {
  let [R, G, B] = saturate([r, g, b], 2.0);
  const tmp = R;
  R = B;
  B = tmp;
  R = Math.pow(clamp01(R * 1.4 - 0.2), 0.8);
  G = Math.pow(clamp01(G * 1.2 - 0.1), 0.9);
  B = Math.pow(clamp01(B * 1.5 - 0.25), 0.75);
  return finish([R, G, B]);
}

// --- measurement ------------------------------------------------------------

const pct = (list: number[], p: number) => {
  const s = [...list].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(p * s.length))];
};
const maxOf = (a: number[]) => a.reduce((x, y) => (y > x ? y : x), 0);

/** Decode an image buffer to float [0,1] RGB plus its dimensions. */
async function rawFloat(buf: Buffer): Promise<{ f: Float64Array; w: number; h: number }> {
  const { data, info } = await sharp(buf).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const f = new Float64Array(data.length);
  for (let i = 0; i < data.length; i++) f[i] = data[i] / 255;
  return { f, w: info.width, h: info.height };
}

/** Apply a LUT to `before` and compare against the real `after`. */
async function evalLut(lut: Lut3D, beforeBuf: Buffer, afterBuf: Buffer) {
  const B = await rawFloat(beforeBuf);
  const A = await rawFloat(afterBuf);
  const res: number[] = [];
  const baseDE: number[] = [];
  const n = Math.min(B.f.length, A.f.length);
  for (let i = 0; i + 2 < n; i += 3) {
    const src: Vec3 = [B.f[i], B.f[i + 1], B.f[i + 2]];
    const want: Vec3 = [A.f[i], A.f[i + 1], A.f[i + 2]];
    const got = applyLut(lut, src, "tetrahedral");
    res.push(deltaE2000(rgbToLab(got), rgbToLab(want)));
    baseDE.push(deltaE2000(rgbToLab(src), rgbToLab(want)));
  }
  return { res, baseDE };
}

function printRow(
  name: string,
  grid: number,
  reported: string,
  res: number[],
  baseDE: number[],
  cover: string,
  ms: number
) {
  const mean = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length;
  const mRes = mean(res);
  const mBase = mean(baseDE);
  console.log(
    [
      name.padEnd(28),
      `${grid}^3`.padEnd(6),
      reported.padStart(8),
      mRes.toFixed(2).padStart(7),
      pct(res, 0.95).toFixed(2).padStart(7),
      maxOf(res).toFixed(2).padStart(7),
      mBase.toFixed(2).padStart(9),
      `${((1 - mRes / mBase) * 100).toFixed(0)}%`.padStart(8),
      cover.padStart(6),
      `${ms}ms`.padStart(7),
    ].join(" ")
  );
}

interface Rect {
  left: number;
  top: number;
  width: number;
  height: number;
}

const GRADES: Array<[string, (c: RGB) => RGB]> = [
  ["California golden/teal", california],
  ["Portra film emulation", portra],
  ["Teal & orange blockbuster", tealOrange],
  ["Bleach bypass", bleachBypass],
  ["Cross-process matrix", crossProcess],
  ["Extreme (hue swap)", extremeHypo],
];

/**
 * Single-frame inference: the app's one-image "emulator" path. The generator
 * sees only the GRADED frame and derives a look from its statistics. Scored on
 * held-out content, since that is what a user would apply the look to.
 */
async function runSingle(
  name: string,
  grade: (c: RGB) => RGB,
  grid: number,
  base: Float64Array,
  heldBase: Float64Array,
  w: number,
  h: number
) {
  const gradedPng = await toPng(mapScene(base, grade), w, h);
  const t0 = Date.now();
  const cube = await generateLUT(gradedPng, grid, 100, ".cube");
  const ms = Date.now() - t0;

  const lut = readCube(cube).lut;
  const graded = mapScene(heldBase, grade);
  const res: number[] = [];
  const baseDE: number[] = [];
  for (let i = 0; i < heldBase.length; i += 3) {
    const src: Vec3 = [heldBase[i], heldBase[i + 1], heldBase[i + 2]];
    const want: Vec3 = [graded[i], graded[i + 1], graded[i + 2]];
    const got = applyLut(lut, src, "tetrahedral");
    res.push(deltaE2000(rgbToLab(got), rgbToLab(want)));
    baseDE.push(deltaE2000(rgbToLab(src), rgbToLab(want)));
  }
  const mean = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length;
  const mRes = mean(res);
  const mBase = mean(baseDE);

  console.log(
    [
      name.padEnd(26),
      `${grid}^3`.padEnd(6),
      "-".padStart(8),
      mRes.toFixed(2).padStart(7),
      pct(res, 0.95).toFixed(2).padStart(7),
      maxOf(res).toFixed(2).padStart(7),
      mBase.toFixed(2).padStart(9),
      `${((1 - mRes / mBase) * 100).toFixed(0)}%`.padStart(8),
      "-".padStart(6),
      `${ms}ms`.padStart(7),
    ].join(" ")
  );
}

async function run(
  name: string,
  grade: (c: RGB) => RGB,
  grid: number,
  train: Float64Array,
  held: Float64Array,
  w = W,
  h = H
) {
  const beforePng = await toPng(train, w, h);
  const afterPng = await toPng(mapScene(train, grade), w, h);
  const t0 = Date.now();
  const solved = await generatePairedLUT(beforePng, afterPng, grid, 100, ".cube");
  const ms = Date.now() - t0;

  const lut = readCube(solved.lutData).lut;
  const graded = mapScene(held, grade);

  const res: number[] = [];
  const base: number[] = [];
  for (let i = 0; i < held.length; i += 3) {
    const src: Vec3 = [held[i], held[i + 1], held[i + 2]];
    const want: Vec3 = [graded[i], graded[i + 1], graded[i + 2]];
    const got = applyLut(lut, src, "tetrahedral");
    res.push(deltaE2000(rgbToLab(got), rgbToLab(want)));
    base.push(deltaE2000(rgbToLab(src), rgbToLab(want)));
  }
  const mean = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length;
  const mRes = mean(res);
  const mBase = mean(base);
  const reproduced = 1 - mRes / mBase;

  const rows = [
    name.padEnd(26),
    `${grid}^3`.padEnd(6),
    solved.meanDeltaE.toFixed(2).padStart(8), // what the app reports
    mRes.toFixed(2).padStart(7),
    pct(res, 0.95).toFixed(2).padStart(7),
    Math.max(maxOf(res), 0).toFixed(2).padStart(7),
    mBase.toFixed(2).padStart(9),
    `${(reproduced * 100).toFixed(0)}%`.padStart(8),
    solved.coverage.toFixed(3).padStart(6),
    `${ms}ms`.padStart(7),
  ];
  console.log(rows.join(" "));
}

async function main() {
  const train = sceneTraining();
  const held = sceneHeldOut();

  console.log("");
  console.log("Held-out replication of synthetic grades (LUT solved from the training pair only)");
  console.log("");
  console.log(
    "grade".padEnd(26),
    "grid".padEnd(6),
    "reported".padStart(8),
    "mean".padStart(7),
    "p95".padStart(7),
    "max".padStart(7),
    "gradeDE00".padStart(9),
    "reprod".padStart(8),
    "cover".padStart(6),
    "solve".padStart(7)
  );
  console.log("-".repeat(105));

  const grid = Number(process.env.GRID || 33);
  for (const [name, grade] of GRADES) {
    await run(name, grade, grid, train, held);
  }

  console.log("");
  console.log("Grid convergence on the hardest tractable grade (California):");
  console.log("");
  for (const g of [17, 33, 65]) {
    await run("  California", california, g, train, held);
  }

  // ---- Experiment 2: realistic conditions ---------------------------------
  // Real footage clusters its colours and users upload full-resolution stills.
  // The solver downsamples to 960 max, so 960x960 is the realistic ceiling.
  const RW = 960;
  const RH = 960;
  const nTrain = sceneNatural(RW, RH, 4711);
  const nHeld = sceneNatural(RW, RH, 1987);

  console.log("");
  console.log(`Realistic content and resolution (${RW}x${RH} training pair, moderate saturation):`);
  console.log("");
  console.log(
    "grade".padEnd(26),
    "grid".padEnd(6),
    "reported".padStart(8),
    "mean".padStart(7),
    "p95".padStart(7),
    "max".padStart(7),
    "gradeDE00".padStart(9),
    "reprod".padStart(8),
    "cover".padStart(6),
    "solve".padStart(7)
  );
  console.log("-".repeat(105));
  for (const [name, grade] of [
    ["California golden/teal", california],
    ["Portra film emulation", portra],
    ["Teal & orange blockbuster", tealOrange],
    ["Bleach bypass", bleachBypass],
    ["Cross-process matrix", crossProcess],
  ] as Array<[string, (c: RGB) => RGB]>) {
    for (const g of [33, 65]) {
      await run(name, grade, g, nTrain, nHeld, RW, RH);
    }
  }

  // ---- Experiment 3: single-frame inference ("emulator" path) -------------
  console.log("");
  console.log("Single-frame inference: LUT derived from ONE graded frame, scored on held-out content");
  console.log("");
  console.log(
    "grade".padEnd(26),
    "grid".padEnd(6),
    "reported".padStart(8),
    "mean".padStart(7),
    "p95".padStart(7),
    "max".padStart(7),
    "gradeDE00".padStart(9),
    "reprod".padStart(8),
    "cover".padStart(6),
    "solve".padStart(7)
  );
  console.log("-".repeat(105));
  for (const [name, grade] of [
    ["California golden/teal", california],
    ["Portra film emulation", portra],
    ["Teal & orange blockbuster", tealOrange],
    ["Cross-process matrix", crossProcess],
  ] as Array<[string, (c: RGB) => RGB]>) {
    for (const g of [33, 65]) {
      await runSingle(name, grade, g, nTrain, nHeld, RW, RH);
    }
  }

  // ---- Experiment 4: a real graded frame pair -----------------------------
  // cinematic_film_scene_3b85db8f (warm) and cinema 1a3fcc2b (teal) are the
  // same frame, differently graded - verified by eye. Held out by REGION so we
  // score the grade on content the solver never saw.
  const beforePath = path.join(process.cwd(), "attached_assets", "stock_images", "cinematic_film_scene_3b85db8f.jpg");
  const afterPath = path.join(process.cwd(), "attached_assets", "stock_images", "cinematic_film_scene_1a3fcc2b.jpg");
  const meta = await sharp(beforePath).metadata();
  const FW = meta.width || 0;
  const FH = meta.height || 0;
  const cutX = Math.round(FW * 0.6);
  const cutY = Math.round(FH * 0.6);

  console.log("");
  console.log(`Real graded frame pair (${FW}x${FH}, warm -> teal), held out by region:`);
  console.log("");
  console.log(
    "region".padEnd(28),
    "grid".padEnd(6),
    "reported".padStart(8),
    "mean".padStart(7),
    "p95".padStart(7),
    "max".padStart(7),
    "gradeDE00".padStart(9),
    "reprod".padStart(8),
    "cover".padStart(6),
    "solve".padStart(7)
  );
  console.log("-".repeat(107));

  const splits: Array<[string, Rect, Rect]> = [
    [
      "left 60% -> right 40%",
      { left: 0, top: 0, width: cutX, height: FH },
      { left: cutX, top: 0, width: FW - cutX, height: FH },
    ],
    [
      "top 60% -> bottom 40%",
      { left: 0, top: 0, width: FW, height: cutY },
      { left: 0, top: cutY, width: FW, height: FH - cutY },
    ],
  ];

  for (const [label, trainRect, testRect] of splits) {
    const bT = await sharp(beforePath).extract(trainRect).png().toBuffer();
    const aT = await sharp(afterPath).extract(trainRect).png().toBuffer();
    const bE = await sharp(beforePath).extract(testRect).png().toBuffer();
    const aE = await sharp(afterPath).extract(testRect).png().toBuffer();

    for (const g of [33, 65]) {
      const t0 = Date.now();
      const solved = await generatePairedLUT(bT, aT, g, 100, ".cube");
      const ms = Date.now() - t0;
      const { res, baseDE } = await evalLut(readCube(solved.lutData).lut, bE, aE);
      printRow(label, g, solved.meanDeltaE.toFixed(2), res, baseDE, solved.coverage.toFixed(3), ms);
    }
    for (const g of [33, 65]) {
      const t0 = Date.now();
      const cube = await generateLUT(aT, g, 100, ".cube");
      const ms = Date.now() - t0;
      const { res, baseDE } = await evalLut(readCube(cube).lut, bE, aE);
      printRow(`${label} [1 frame]`, g, "-", res, baseDE, "-", ms);
    }
  }
  console.log("");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
