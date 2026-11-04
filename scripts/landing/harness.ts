/**
 * Browser side of render-media.mjs: renders a frame through the real Kinora
 * chain (look LUT + WebGL texture pass), exactly as Develop does.
 */
import { LabRenderer } from "@/lib/lab/renderer";
import { DEFAULT_PARAMS, bakeLut, pickLook } from "@/lib/lab/pipeline";
import { textureState } from "@/lib/lab/texture";

const cache = new Map<string, OffscreenCanvas>();
async function load(url: string) {
  const hit = cache.get(url);
  if (hit) return hit;
  const img = await createImageBitmap(await (await fetch(url)).blob());
  const c = new OffscreenCanvas(img.width, img.height);
  c.getContext("2d")!.drawImage(img, 0, 0);
  cache.set(url, c);
  return c;
}

let renderer: LabRenderer | null = null;
let canvas: HTMLCanvasElement;
(window as any).renderLook = async (url: string, look: string, extra: Record<string, unknown>, seed = 7) => {
  const src = await load(url);
  if (!renderer) { canvas = document.createElement("canvas"); renderer = new LabRenderer(canvas); }
  renderer.setImage(src as any, src.width, src.height);
  const p = { ...DEFAULT_PARAMS, ...pickLook(DEFAULT_PARAMS, look), ...extra };
  renderer.setLut(bakeLut(p as any, null, 33), 33);
  const ts = textureState(p as any, { video: false });
  renderer.render({ ...ts, crop: [0, 0, 1, 1], device: null, seed } as any, src.width, src.height);
  return canvas.toDataURL("image/png");
};
(window as any).ready = true;
