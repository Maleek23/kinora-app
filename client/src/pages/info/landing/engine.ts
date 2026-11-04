/**
 * The landing page's live darkroom: Kinora's real engine (look LUT from the
 * film simulator + the WebGL texture pass), the same chain Develop runs,
 * wrapped for small in-page previews. Loaded on demand so the page itself
 * stays light.
 *
 * Colour changes (negative, print, process, printer points) need a new LUT:
 * while a control moves we bake a quick 17-point LUT, then the full 33-point
 * one once it settles. Texture changes (grain, halation, edge burn, skin)
 * only re-run the shader.
 */
import { LabRenderer } from "@/lib/lab/renderer";
import { DEFAULT_PARAMS, bakeHeadLut, bakeLut, needsHeadLut, pickLook, type LabParams } from "@/lib/lab/pipeline";
import { textureState } from "@/lib/lab/texture";

export { FILM_DATA } from "@/lib/lab/filmsim/data/films";
export { PRINT_NEGATIVES, PRINT_STOCKS, DEFAULT_PARAMS } from "@/lib/lab/pipeline";
export { devGamma, PUSH_MODEL, POINT_STOPS, COLOR_PRINTS, BW_PRINT, isBwFilm } from "@/lib/lab/filmsim/sim";

const COLOUR_KEYS = ["look", "printNeg", "printStock", "push", "bleach", "printDensity", "printR", "printG", "printB", "sourceGain", "unbake"] as const;

/** Lab params for a look plus overrides, the way Develop builds them. */
export const paramsFor = (look: string, extra: Partial<LabParams> = {}): LabParams =>
  ({ ...DEFAULT_PARAMS, ...pickLook(DEFAULT_PARAMS, look), ...extra } as LabParams);

const luts = new Map<string, Float32Array>();
function lut(p: LabParams, size: number, head = false) {
  const key = (head ? "h" : "") + size + JSON.stringify(COLOUR_KEYS.map(k => p[k as keyof LabParams] ?? null));
  let l = luts.get(key);
  if (!l) {
    l = head ? bakeHeadLut(p, null, size) : bakeLut(p, null, size);
    if (luts.size > 60) luts.delete(luts.keys().next().value!);
    luts.set(key, l);
  }
  return l;
}
const keyOf = (p: LabParams, size: number, head: boolean) => (head ? "h" : "") + size + JSON.stringify(COLOUR_KEYS.map(k => p[k as keyof LabParams] ?? null));
const hasLut = (p: LabParams, size: number) => luts.has(keyOf(p, size, false)) && (!needsHeadLut(p) || luts.has(keyOf(p, size, true)));

export class LiveEngine {
  readonly renderer: LabRenderer;
  private w = 0; private h = 0;
  private settle = 0;
  constructor(readonly canvas: HTMLCanvasElement) { this.renderer = new LabRenderer(canvas); }

  setSource(img: TexImageSource & { width: number; height: number }) {
    this.w = img.width; this.h = img.height;
    this.renderer.setImage(img, img.width, img.height);
  }

  /** Renders now (a quick LUT if the full one isn't ready), then refines once the controls settle. */
  render(p: LabParams, onRefined?: () => void) {
    if (!this.w) return;
    clearTimeout(this.settle);
    const ready = hasLut(p, 33);
    this.draw(p, ready ? 33 : 17);
    if (!ready) this.settle = window.setTimeout(() => { this.draw(p, 33); onRefined?.(); }, 160);
    else onRefined?.();
  }

  private draw(p: LabParams, size: number) {
    // Light leaks add exposure above source white; the headroom LUT lets the film's shoulder take it (as in Develop)
    const head = needsHeadLut(p) ? lut(p, size, true) : null;
    this.renderer.setLut(lut(p, size), size, head ? { data: head, size } : null);
    const ts = textureState(p, { video: false });
    this.renderer.render({ ...ts, crop: [0, 0, 1, 1], device: null, seed: 7 } as Parameters<LabRenderer["render"]>[0], this.w, this.h);
  }

  dispose() { clearTimeout(this.settle); this.renderer.gl.getExtension("WEBGL_lose_context")?.loseContext(); }
}

/** Loads an image and decodes it off the main thread where the browser can. */
export async function loadBitmap(url: string): Promise<ImageBitmap | HTMLImageElement> {
  const img = new Image();
  img.decoding = "async";
  img.src = url;
  await img.decode();
  return img;
}

/** Is WebGL2 there at all? (Checked before loading anything big.) */
export function canRenderLive(): boolean {
  try { return !!document.createElement("canvas").getContext("webgl2"); } catch { return false; }
}
