/**
 * Small previews for looks that are more than colour. A tape, a flash or a date
 * in the corner doesn't show in a colour table, so these looks go through the
 * real renderer; every other look keeps the quicker colour-only path.
 */
import type { CustomLut, LabParams } from "./pipeline";
import { bakeLutAsync } from "./colorworker";
import { LabRenderer } from "./renderer";
import { textureState } from "./texture";

type Pixels = { data: Uint8ClampedArray; width: number; height: number };

/** Would a colour-only thumbnail misrepresent this look? */
export function showsEffects(p: Partial<LabParams>): boolean {
  if (p.textureBypass) return false;
  return (p.tape ?? 0) > 0.05 || (p.flash ?? 0) > 0.2 || !!p.dateStamp;
}

let shared: LabRenderer | null = null;
function renderer(): LabRenderer {
  if (!shared || shared.gl.isContextLost()) shared = new LabRenderer(document.createElement("canvas"));
  return shared;
}

/** The picture in the look with its effects, at its own size. `lut` (17-point) replaces the look's own colour table. */
export async function effectPixels(src: Pixels, params: LabParams, custom: CustomLut | null, signal?: AbortSignal, lut?: Float32Array): Promise<Uint8ClampedArray> {
  // Grain is finer than a thumbnail's pixels; it only adds speckle here
  const p: LabParams = { ...params, grain: 0, halation: 0 };
  // On-screen text needs room to be read
  if (Math.min(src.width, src.height) < 160) p.tapeText = "none";
  const table = lut ?? (await bakeLutAsync(p, custom, 17, { signal })).lut;
  signal?.throwIfAborted();
  const { width: w, height: h } = src, r = renderer(), gl = r.gl;
  r.setImage(new ImageData(new Uint8ClampedArray(src.data), w, h), w, h);
  r.setLut(table, 17, null);
  r.render({ ...textureState(p), tapeLines: Math.round(h / 2.4), seed: 5, clipSeed: 5, crop: [0, 0, 1, 1], device: null, outScale: 1 }, w, h);
  const up = new Uint8Array(w * h * 4), out = new Uint8ClampedArray(w * h * 4), row = w * 4;
  gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, up);
  for (let y = 0; y < h; y++) out.set(up.subarray((h - 1 - y) * row, (h - y) * row), y * row);
  return out;
}
