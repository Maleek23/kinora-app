/**
 * Look Lab engine on the server: reference images and/or reference videos →
 * one look, built by the same analyzer the Develop page uses
 * (client/src/lib/lab/analyzer.ts via reference.ts), so a reference gives the
 * same result everywhere.
 *
 * Videos are sampled across the whole clip; letterbox bars are masked and
 * black, blown, flat (end card / title) and duplicate frames are skipped.
 */
import { execFile } from "child_process";
import { promisify } from "util";
import { mkdtemp, writeFile, readFile, readdir, rm } from "fs/promises";
import { tmpdir } from "os";
import { join } from "path";
import sharp from "sharp";
import ffmpegPath from "ffmpeg-static";
import { ANALYSIS_EDGE, measure, type LookProfile, type Pixels } from "../../../client/src/lib/lab/analyzer";
import { buildReferenceLook, measureReferences, UNTOUCHED_SOURCE, type ReferenceInput, type ReferenceReport } from "../../../client/src/lib/lab/reference";
import { exportLUT, type LUTFormat } from "./generator";
import type { LUTPoint } from "./professional-lut-builder";

const execFileAsync = promisify(execFile);

/** Decode an image buffer to RGBA pixels at the analysis size. */
export async function decodePixels(buf: Buffer, edge = ANALYSIS_EDGE): Promise<Pixels> {
  const { data, info } = await sharp(buf, { failOn: "none" })
    .rotate()
    .resize({ width: edge, height: edge, fit: "inside", withoutEnlargement: true })
    .toColorspace("srgb")
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  return { data: new Uint8ClampedArray(data.buffer, data.byteOffset, data.length), width: info.width, height: info.height };
}

async function probeDurationSec(path: string): Promise<number> {
  try { await execFileAsync(ffmpegPath as unknown as string, ["-hide_banner", "-i", path]); }
  catch (err) {
    const m = ((err as { stderr?: string }).stderr || "").match(/Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/);
    if (m) return +m[1] * 3600 + +m[2] * 60 + parseFloat(m[3]);
  }
  return 0;
}

/** Sample `count` frames spread across a clip (JPEG buffers, long edge ≤ 1280). */
export async function sampleVideoFrames(video: Buffer, count = 24): Promise<{ frames: Buffer[]; durationSec: number }> {
  const dir = await mkdtemp(join(tmpdir(), "kinora-look-"));
  const input = join(dir, "input");
  try {
    await writeFile(input, video);
    const dur = await probeDurationSec(input);
    const n = Math.max(4, Math.min(48, count));
    const fps = dur > 0 ? n / dur : 1;
    await execFileAsync(ffmpegPath as unknown as string, [
      "-hide_banner", "-loglevel", "error", "-i", input,
      "-vf", `fps=${fps.toFixed(5)},scale='min(1280,iw)':-2`,
      "-frames:v", String(n), "-q:v", "3", join(dir, "f_%03d.jpg"),
    ], { maxBuffer: 1024 * 1024 * 64 });
    const files = (await readdir(dir)).filter(f => f.startsWith("f_")).sort();
    const frames: Buffer[] = [];
    for (const f of files) frames.push(await readFile(join(dir, f)));
    return { frames, durationSec: dur };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

export interface LookLabInput {
  images?: { name: string; data: Buffer }[];
  videos?: { name: string; data: Buffer }[];
  /** Frames already decoded per video (e.g. in a browser); used like `videos`. */
  videoFrames?: { name: string; frames: Buffer[] }[];
  /** Optional photo the look should be matched to (otherwise: any footage). */
  target?: Buffer;
  gridSize: number;
  format: LUTFormat;
  precision?: string;
  /** 0-100: blend toward no change. */
  intensity?: number;
  title?: string;
  framesPerVideo?: number;
}

export interface LookLabResult {
  lutData: string;
  lutMap: LUTPoint[];
  traits: string[];
  texture: { grain: number; grainSize: number; vignette: number; softness: number };
  report: ReferenceReport[];
  used: number;
  /** A few usable reference frames (JPEG data URLs) for the result workspace. */
  samples: string[];
}

export async function buildLookFromReferences(o: LookLabInput): Promise<LookLabResult> {
  const refs: ReferenceInput[] = [];
  const sampleBufs: Buffer[] = [];
  for (const img of o.images ?? []) { refs.push({ name: img.name, pixels: await decodePixels(img.data) }); sampleBufs.push(img.data); }
  const clips: { name: string; frames: Buffer[] }[] = [...(o.videoFrames ?? [])];
  for (const v of o.videos ?? []) clips.push({ name: v.name, frames: (await sampleVideoFrames(v.data, o.framesPerVideo ?? 24)).frames });
  for (const v of clips) {
    const frames = v.frames;
    // Each clip counts about as much as one still, however many frames it gives
    const w = 1 / Math.max(1, Math.sqrt(frames.length));
    for (let i = 0; i < frames.length; i++) { refs.push({ name: `${v.name} · frame ${i + 1}`, pixels: await decodePixels(frames[i]), weight: w }); sampleBufs.push(frames[i]); }
  }
  if (!refs.length) throw new Error("Add at least one reference image or video.");

  const { profiles, weights, report } = measureReferences(refs);
  if (!profiles.length) throw new Error("None of the references could be used (all black, blown out or title cards).");

  let source: LookProfile = UNTOUCHED_SOURCE;
  if (o.target) source = measure(await decodePixels(o.target));

  const size = o.gridSize;
  const look = buildReferenceLook(profiles, weights, o.title ?? "Kinora Look", source, undefined, size);
  const k = Math.max(0, Math.min(100, o.intensity ?? 100)) / 100, st = 1 / (size - 1);
  const lutMap: LUTPoint[] = [];
  for (let b = 0, i = 0; b < size; b++) for (let g = 0; g < size; g++) for (let r = 0; r < size; r++, i += 3) {
    const d = look.lut.data;
    lutMap.push({ r: r * st + (d[i] - r * st) * k, g: g * st + (d[i + 1] - g * st) * k, b: b * st + (d[i + 2] - b * st) * k });
  }
  const lutData = exportLUT(lutMap, size, o.format, o.precision ?? "10", {
    name: o.title ?? "Kinora Look",
    description: `Look Lab: ${profiles.length} reference${profiles.length > 1 ? "s" : ""}`,
  });

  // Up to four used references as small previews
  const samples: string[] = [];
  for (let i = 0; i < refs.length && samples.length < 4; i++) {
    if (!report[i]?.used) continue;
    const jpg = await sharp(sampleBufs[i]).rotate().resize({ width: 480, height: 480, fit: "inside" }).jpeg({ quality: 78 }).toBuffer();
    samples.push(`data:image/jpeg;base64,${jpg.toString("base64")}`);
  }

  return { lutData, lutMap, traits: look.traits, texture: look.texture, report, used: profiles.length, samples };
}
