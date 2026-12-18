/**
 * Find the look: given the same shot before and after a grade, which Kinora look
 * made the after? Every look is tried on a sample of the before's pixels and
 * compared with the after in CIEDE2000. A trimmed mean ignores the worst half,
 * so captions, app bars and JPEG blocks in a screenshot don't decide it.
 *
 * Compare small frames (about 96 px on the long edge): averaging over blocks hides
 * JPEG noise and the odd pixel of misalignment. Measured on four looks: the right
 * look (or a look with exactly the same colour) came first every time, scoring
 * about 2 from a clean export and 4–5 through a phone screenshot; a grade that
 * isn't a Kinora look scored 7.5. For a grade that isn't ours it still names the
 * closest look, and says so.
 */
import { deltaE2000 } from "../../../../packages/color-core/src/ciede2000";
import { DEFAULT_PARAMS, LOOKS, bakeLut, lookOnly, lutPixels, pickLook, srgbToLab, type LabParams, type Vec3 } from "./pipeline";

export interface FindPixels { data: Uint8ClampedArray; width: number; height: number }
export interface LookMatch { id: string; name: string; score: number }
export type Verdict = "exact" | "close" | "nearest";
/** Renders a strip of pixels through a look (in the colour worker in the app, directly in tests). */
export type RenderLook = (params: LabParams, strip: FindPixels, signal?: AbortSignal) => Promise<Uint8ClampedArray>;

/** The LUT size used to compare looks: plenty to tell them apart, cheap to bake. */
export const FIND_SIZE = 17;
/** The long edge both frames are scaled to before comparing. */
export const FIND_EDGE = 96;
/** Below this the after is this look, from a clean export. */
export const EXACT = 2.5;
/** Below this it's very likely this look: a screenshot, a re-save or a small tweak on top. */
export const CLOSE = 5.5;

/** A look's colour on its own, as its LUT export renders it. */
export const lookParams = (id: string): LabParams => lookOnly({ ...DEFAULT_PARAMS, ...pickLook(DEFAULT_PARAMS, id) } as LabParams);

/** Sample matching pixels from the before and after (same size) into a one-row strip and Lab colours. */
export function samplePair(before: FindPixels, after: FindPixels, max = 2400): { strip: FindPixels; afterLab: Vec3[] } {
  if (before.width !== after.width || before.height !== after.height) throw new Error("The before and after must be the same size.");
  const n = before.width * before.height, step = Math.max(1, Math.floor(n / max));
  const idx: number[] = [];
  for (let k = 0; k < n; k += step) idx.push(k * 4);
  const data = new Uint8ClampedArray(idx.length * 4), afterLab: Vec3[] = [];
  idx.forEach((i, k) => {
    data[k * 4] = before.data[i]; data[k * 4 + 1] = before.data[i + 1]; data[k * 4 + 2] = before.data[i + 2]; data[k * 4 + 3] = 255;
    afterLab.push(srgbToLab([after.data[i] / 255, after.data[i + 1] / 255, after.data[i + 2] / 255]));
  });
  return { strip: { data, width: idx.length, height: 1 }, afterLab };
}

/**
 * Trimmed-mean CIEDE2000 between a rendered strip and the after's colours. A screenshot is
 * often brighter or darker than the original export (platform processing, screen brightness),
 * so the after's lightness is lined up first by the median difference, capped at 12 L*.
 */
export function pairScore(got: Uint8ClampedArray, afterLab: Vec3[], keep = 0.5): number {
  const gl = afterLab.map((_, k) => srgbToLab([got[k * 4] / 255, got[k * 4 + 1] / 255, got[k * 4 + 2] / 255]));
  const dl = afterLab.map((b, k) => b[0] - gl[k][0]).sort((x, y) => x - y);
  const shift = Math.max(-12, Math.min(12, dl[Math.floor(dl.length / 2)] ?? 0));
  const v = afterLab.map((b, k) => {
    const a = gl[k];
    return deltaE2000({ l: a[0] + shift, a: a[1], b: a[2] }, { l: b[0], a: b[1], b: b[2] });
  }).sort((x, y) => x - y);
  const m = Math.max(1, Math.floor(v.length * keep));
  let s = 0; for (let k = 0; k < m; k++) s += v[k];
  return s / m;
}

/** Renders a strip through a look on this thread (tests, or no worker). */
export const renderHere: RenderLook = async (params, strip) =>
  lutPixels(strip.data, { size: FIND_SIZE, data: bakeLut(params, null, FIND_SIZE), title: "find" });

/** Rank every Kinora look by how well it turns the before into the after, best first. */
export async function findLook(before: FindPixels, after: FindPixels, render: RenderLook = renderHere,
  o: { signal?: AbortSignal; onProgress?: (done: number, total: number) => void; ids?: string[] } = {}): Promise<LookMatch[]> {
  const { strip, afterLab } = samplePair(before, after);
  const looks = o.ids ? LOOKS.filter(l => o.ids!.includes(l.id)) : LOOKS;
  const out: LookMatch[] = [];
  for (let k = 0; k < looks.length; k++) {
    if (o.signal?.aborted) throw new DOMException("cancelled", "AbortError");
    const got = await render(lookParams(looks[k].id), strip, o.signal);
    out.push({ id: looks[k].id, name: looks[k].name, score: pairScore(got, afterLab) });
    o.onProgress?.(k + 1, looks.length);
  }
  return out.sort((a, b) => a.score - b.score);
}

export const verdictOf = (score: number): Verdict => (score < EXACT ? "exact" : score < CLOSE ? "close" : "nearest");

/** Looks after the best one that render the same colour (e.g. a camera body and its digital twin). */
export const sameColour = (m: LookMatch[]) => m.slice(1).filter(x => x.score - m[0].score < 0.15);

/** How much the two frames differ in shape: 0 is identical framing. Used to warn before matching. */
export const aspectGap = (a: { width: number; height: number }, b: { width: number; height: number }) =>
  Math.abs(Math.log((a.width / a.height) / (b.width / b.height)));
