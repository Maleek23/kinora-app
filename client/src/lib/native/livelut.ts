/**
 * Cubes for the iPhone camera's live look (Shoot v2).
 *
 * The native side shows the camera feed through a Core Image colour cube with
 * colour management switched off, so the cube maps the camera's own code values
 * straight to what the screen shows:
 *  - Live cube: camera log codes (Apple Log on iPhone 15 Pro and later) or
 *    Rec.709 video codes in -> the film look -> sRGB display codes out.
 *  - Still cube: the developed photo as Develop receives it (sRGB-encoded; RAW is
 *    stored one stop dark, restored here by sourceGain) -> the same look ->
 *    sRGB out. It renders the graded JPEG saved next to the RAW, so the graded
 *    copy matches what Develop shows for that shot (colour only, no texture).
 *
 * Both are 33-point cubes packed as RGBA float32, red fastest, which is the
 * layout CIColorCube expects.
 */
import { bakeLut, lookOnly, type CustomLut, type LabParams } from "@/lib/lab/pipeline";
import { LOG_SPACES, type LogSpace } from "@/lib/lab/logspaces";
import { bakeLogLut } from "@/lib/lab/logexport";

export type LiveInputSpace = "apple-log" | "rec709";
export const LIVE_CUBE_SIZE = 33;

/** The log space a live input decodes with. */
export function liveLogSpace(input: LiveInputSpace): LogSpace {
  const id = input === "apple-log" ? "applelog" : "rec709-camera";
  const s = LOG_SPACES.find(x => x.id === id);
  if (!s) throw new Error(`Missing log space ${id}`);
  return s;
}

/** RGB float32 (3 per texel) -> RGBA float32 with alpha 1. */
export function rgbToRgba(rgb: Float32Array): Float32Array {
  const n = rgb.length / 3, out = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) {
    out[i * 4] = rgb[i * 3]; out[i * 4 + 1] = rgb[i * 3 + 1]; out[i * 4 + 2] = rgb[i * 3 + 2]; out[i * 4 + 3] = 1;
  }
  return out;
}

/** Little-endian float32 bytes as base64 (what the native side decodes into Data). */
export function floatsToBase64(f: Float32Array): string {
  const bytes = new Uint8Array(f.buffer, f.byteOffset, f.byteLength);
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, Array.from(bytes.subarray(i, i + 0x8000)));
  return btoa(s);
}

/** Viewfinder cube: camera codes in, look applied, sRGB display codes out (RGBA). */
export async function bakeLiveCube(params: LabParams, custom: CustomLut | null, input: LiveInputSpace): Promise<Float32Array> {
  const rgb = await bakeLogLut(params, custom, liveLogSpace(input), LIVE_CUBE_SIZE, undefined, "srgb");
  return rgbToRgba(rgb);
}

/**
 * Cube for the graded still saved with each shot: the developed photo (sRGB codes)
 * in, sRGB out. RAW is developed one stop dark; `gain` restores it, as in Develop.
 */
export function bakeStillCube(params: LabParams, custom: CustomLut | null, raw: boolean, gain: number): Float32Array {
  const p: LabParams = raw ? { ...lookOnly(params), unbake: 0, sourceGain: gain } : lookOnly(params);
  return rgbToRgba(bakeLut({ ...p, grain: 0, halation: 0 } as LabParams, custom, LIVE_CUBE_SIZE));
}
