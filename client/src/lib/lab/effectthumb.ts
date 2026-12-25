/**
 * Small previews for looks that are more than colour. A tape, a flash or a date
 * in the corner doesn't show in a colour table, so these looks go through the
 * real renderer; every other look keeps the quicker colour-only path.
 */
import { BODY_KEYS, LOOKS, type CustomLut, type LabParams } from "./pipeline";
import { bakeLutAsync } from "./colorworker";
import { LabRenderer } from "./renderer";
import { textureState } from "./texture";

type Pixels = { data: Uint8ClampedArray; width: number; height: number };

/** Previews often name only the look. Fill in the effects it is designed with, wherever the settings don't say otherwise. */
export function withLookEffects(p: LabParams): LabParams {
  const preset = LOOKS.find(l => l.id === p.look)?.preset as Record<string, unknown> | undefined;
  if (!preset) return p;
  const out = { ...p } as unknown as Record<string, unknown>;
  for (const k of BODY_KEYS) if (out[k] === undefined && preset[k] !== undefined) out[k] = preset[k];
  return out as unknown as LabParams;
}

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
  // At this size the tape has to be drawn coarser to be seen at all; the text needs room
  const small = Math.min(src.width, src.height) < 320;
  if (small && p.tape) p.tape = Math.min(1, p.tape * 1.25);
  if (Math.min(src.width, src.height) < 100) p.tapeText = "none";
  const table = lut ?? (await bakeLutAsync(p, custom, 17, { signal })).lut;
  signal?.throwIfAborted();
  const { width: w, height: h } = src, r = renderer(), gl = r.gl;
  r.setImage(new ImageData(new Uint8ClampedArray(src.data), w, h), w, h);
  r.setLut(table, 17, null);
  r.render({ ...textureState(p), tapeLines: Math.round(h / (small ? 2.4 : 1.9)), tapeTextScale: small ? 1.7 : 1, seed: 5, clipSeed: 5, crop: [0, 0, 1, 1], device: null, outScale: 1 }, w, h);
  const up = new Uint8Array(w * h * 4), out = new Uint8ClampedArray(w * h * 4), row = w * 4;
  gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, up);
  for (let y = 0; y < h; y++) out.set(up.subarray((h - 1 - y) * row, (h - y) * row), y * row);
  return out;
}
