/**
 * Video LUT check.
 *
 * Applies a .cube to real video frames and reports numbers, instead of asking
 * you to judge a look by eye:
 *
 *   1. extracts frames from the source clip (lossless PNG, so no codec noise)
 *   2. applies the LUT to each frame with ffmpeg's lut3d (tetrahedral, the
 *      same interpolation colour-core uses)
 *   3. re-applies the LUT to the same frame with colour-core and compares the
 *      two results - this checks that ffmpeg and the engine agree, i.e. that
 *      the .cube is being interpreted the same way by both
 *   4. if --reference is supplied (a graded clip of the same content), reports
 *      residual dE00 and what share of the grade was reproduced
 *
 * Usage:
 *   node video-lut-check.mjs --video before.mp4 --cube look.cube \
 *        [--reference graded.mp4] [--frames 8] [--out graded-preview.mp4] [--work <dir>]
 *
 * Notes:
 *   - ffmpeg is taken from node_modules/ffmpeg-static (already installed).
 *   - The LUT is passed to the filter by basename with cwd set to its folder,
 *     which avoids Windows drive-letter escaping inside filter syntax.
 */

import { execFile } from "node:child_process";
import { promisify } from "node:util";
import fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import sharp from "sharp";
import { readCube, applyLut, deltaE2000, rgbToLab, type Vec3 } from "../packages/color-core/src/index";

const exec = promisify(execFile);
const FFMPEG = path.join(process.cwd(), "node_modules", "ffmpeg-static", "ffmpeg.exe");

interface Options {
  video: string;
  cube: string;
  reference?: string;
  frames: number;
  out?: string;
  work?: string;
}

function parseArgs(argv: string[]): Options {
  const get = (flag: string) => {
    const i = argv.indexOf(flag);
    return i >= 0 ? argv[i + 1] : undefined;
  };
  const video = get("--video");
  const cube = get("--cube");
  if (!video || !cube) throw new Error("Usage: --video <clip> --cube <lut.cube> [--reference <clip>] [--frames N] [--out <clip.mp4>]");
  return {
    video: path.resolve(video),
    cube: path.resolve(cube),
    reference: get("--reference") ? path.resolve(get("--reference")!) : undefined,
    frames: Number(get("--frames") || 8),
    out: get("--out") ? path.resolve(get("--out")!) : undefined,
    work: get("--work") ? path.resolve(get("--work")!) : undefined,
  };
}

async function extractFrames(video: string, dir: string, count: number): Promise<string[]> {
  await fs.mkdir(dir, { recursive: true });
  // 1 fps, capped: deterministic and duration-independent.
  await exec(FFMPEG, [
    "-y", "-i", video,
    // Cap width so 4K sources stay cheap; the reference uses the same chain.
    "-vf", "fps=1,scale='min(1280,iw)':-2",
    "-frames:v", String(count),
    path.join(dir, "f%03d.png"),
  ]);
  const names = (await fs.readdir(dir)).filter((n) => n.endsWith(".png")).sort();
  return names.map((n) => path.join(dir, n));
}

async function applyToFrame(frame: string, cube: string, out: string): Promise<void> {
  await exec(FFMPEG, [
    "-y", "-i", frame,
    "-vf", `lut3d=file=${path.basename(cube)}:interp=tetrahedral`,
    out,
  ], { cwd: path.dirname(cube) });
}

async function rawOf(file: string): Promise<Float64Array> {
  const { data } = await sharp(file).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const f = new Float64Array(data.length);
  for (let i = 0; i < data.length; i++) f[i] = data[i] / 255;
  return f;
}

async function deOfFiles(a: string, b: string): Promise<number[]> {
  const A = await rawOf(a);
  const B = await rawOf(b);
  const n = Math.min(A.length, B.length);
  const out: number[] = [];
  for (let i = 0; i + 2 < n; i += 3) {
    const x: Vec3 = [A[i], A[i + 1], A[i + 2]];
    const y: Vec3 = [B[i], B[i + 1], B[i + 2]];
    out.push(deltaE2000(rgbToLab(x), rgbToLab(y)));
  }
  return out;
}

const mean = (a: number[]) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0);
const p95 = (a: number[]) => {
  const s = [...a].sort((x, y) => x - y);
  return s.length ? s[Math.min(s.length - 1, Math.floor(s.length * 0.95))] : 0;
};
const maxOf = (a: number[]) => a.reduce((x, y) => (y > x ? y : x), 0);

async function main() {
  const opt = parseArgs(process.argv.slice(2));
  const work = opt.work || (await fs.mkdtemp(path.join(os.tmpdir(), "chroma-video-")));
  const beforeDir = path.join(work, "before");
  const gradedDir = path.join(work, "graded");
  const refDir = path.join(work, "reference");
  await fs.mkdir(beforeDir, { recursive: true });
  await fs.mkdir(gradedDir, { recursive: true });

  const lut = readCube(await fs.readFile(opt.cube, "utf8")).lut;
  console.log("");
  console.log(`video : ${opt.video}`);
  console.log(`cube  : ${path.basename(opt.cube)} (${lut.size}^3, tetrahedral)`);
  console.log(`work  : ${work}`);
  console.log("");

  const frames = await extractFrames(opt.video, beforeDir, opt.frames);
  if (!frames.length) throw new Error("No frames extracted - is the file a video?");
  console.log(`extracted ${frames.length} frame(s) at 1 fps`);
  console.log("");
  console.log(
    "frame".padEnd(8),
    "grade dE00".padStart(11),
    "ffmpeg vs engine".padStart(17),
    "engine max".padStart(11)
  );
  console.log("-".repeat(52));

  const strengths: number[] = [];
  const agreements: number[] = [];

  for (const frame of frames) {
    const name = path.basename(frame);
    const ffOut = path.join(gradedDir, name);
    await applyToFrame(frame, opt.cube, ffOut);

    // Independent application with colour-core on the same pixels.
    const src = await rawOf(frame);
    const coreOut = new Float64Array(src.length);
    for (let i = 0; i + 2 < src.length; i += 3) {
      const got = applyLut(lut, [src[i], src[i + 1], src[i + 2]], "tetrahedral");
      coreOut[i] = got[0];
      coreOut[i + 1] = got[1];
      coreOut[i + 2] = got[2];
    }
    const corePng = path.join(gradedDir, `core-${name}`);
    const bytes = Buffer.alloc(coreOut.length);
    for (let i = 0; i < coreOut.length; i++) bytes[i] = Math.round(Math.max(0, Math.min(1, coreOut[i])) * 255);
    const meta = await sharp(frame).metadata();
    await sharp(bytes, { raw: { width: meta.width!, height: meta.height!, channels: 3 } }).png().toFile(corePng);

    const strength = mean(await deOfFiles(frame, ffOut));
    const agreement = await deOfFiles(ffOut, corePng);
    strengths.push(strength);
    agreements.push(mean(agreement));

    console.log(
      name.padEnd(8),
      strength.toFixed(3).padStart(11),
      mean(agreement).toFixed(3).padStart(17),
      maxOf(agreement).toFixed(3).padStart(11)
    );
  }

  console.log("-".repeat(52));
  console.log(
    "mean".padEnd(8),
    mean(strengths).toFixed(3).padStart(11),
    mean(agreements).toFixed(3).padStart(17)
  );
  console.log("");
  console.log("grade dE00      = how far the LUT moves the image (its strength).");
  console.log("ffmpeg vs engine= dE00 between ffmpeg's lut3d result and colour-core's, same frame.");
  console.log("                  Near zero means both read the .cube identically.");

  if (opt.reference) {
    await fs.mkdir(refDir, { recursive: true });
    const refs = await extractFrames(opt.reference, refDir, frames.length);
    const residual: number[] = [];
    for (let i = 0; i < Math.min(refs.length, frames.length); i++) {
      const name = path.basename(frames[i]);
      for (const v of await deOfFiles(path.join(gradedDir, name), refs[i])) residual.push(v);
    }
    console.log("");
    console.log(
      `reference residual: mean ${mean(residual).toFixed(2)} dE00, p95 ${p95(residual).toFixed(2)}, ` +
        `max ${maxOf(residual).toFixed(2)}`
    );
    const base = mean(strengths);
    if (base > 0) console.log(`reproduced: ${(((1 - mean(residual) / base) * 100) | 0)}% of the grade`);
  }

  if (opt.out) {
    await exec(FFMPEG, [
      "-y", "-i", opt.video,
      "-vf", `lut3d=file=${path.basename(opt.cube)}:interp=tetrahedral`,
      "-c:v", "libx264", "-crf", "16", "-pix_fmt", "yuv420p",
      opt.out,
    ], { cwd: path.dirname(opt.cube) });
    console.log("");
    console.log(`graded video: ${opt.out}`);
  }

  console.log("");
  console.log(`frames kept in: ${work}`);
  console.log("");
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
