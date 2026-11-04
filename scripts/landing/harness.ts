/**
 * Browser side of render-media.mjs: renders a frame through the real Kinora
 * chain (look LUT + WebGL texture pass), exactly as Develop does. RAW files go
 * through Kinora's own DNG decoder first, with the same source settings
 * Develop gives an imported DNG (no phone unbake, highlight headroom restored,
 * scene white balance from the file).
 */
import { LabRenderer } from "@/lib/lab/renderer";
import { DEFAULT_PARAMS, bakeHeadLut, bakeLut, needsHeadLut, pickLook } from "@/lib/lab/pipeline";
import { textureState } from "@/lib/lab/texture";
import { decodeDng } from "@/lib/lab/dng";
import { readSourceInfo } from "@/lib/lab/meta";

type Source = { canvas: OffscreenCanvas | HTMLCanvasElement; base: Record<string, unknown> };
const cache = new Map<string, Source>();

async function loadImage(url: string): Promise<Source> {
  const img = await createImageBitmap(await (await fetch(url)).blob());
  const c = new OffscreenCanvas(img.width, img.height);
  c.getContext("2d")!.drawImage(img, 0, 0);
  return { canvas: c, base: {} };
}

async function loadDng(url: string, maxPixels: number): Promise<Source> {
  const blob = await (await fetch(url)).blob();
  const info = await readSourceInfo(blob).catch(() => null);
  const d = await decodeDng(blob, maxPixels);
  const swap = d.orientation >= 5;
  const W = d.width, H = d.height;
  const c = document.createElement("canvas");
  c.width = swap ? H : W; c.height = swap ? W : H;
  const tmp = document.createElement("canvas"); tmp.width = W; tmp.height = H;
  tmp.getContext("2d")!.putImageData(new ImageData(d.rgba as any, W, H), 0, 0);
  const tf: Record<number, [number, number, number, number, number, number]> = {
    1: [1, 0, 0, 1, 0, 0], 2: [-1, 0, 0, 1, W, 0], 3: [-1, 0, 0, -1, W, H], 4: [1, 0, 0, -1, 0, H],
    5: [0, 1, 1, 0, 0, 0], 6: [0, 1, -1, 0, H, 0], 7: [0, -1, -1, 0, H, W], 8: [0, -1, 1, 0, 0, W],
  };
  const ctx = c.getContext("2d")!;
  ctx.setTransform(...(tf[d.orientation] ?? tf[1]));
  ctx.drawImage(tmp, 0, 0);
  return { canvas: c, base: { unbake: 0, sourceGain: d.gain, ...(info?.kelvin ? { sceneKelvin: info.kelvin } : {}) } };
}

let renderer: LabRenderer | null = null;
let canvas: HTMLCanvasElement;
(window as any).renderLook = async (url: string, look: string, extra: Record<string, unknown>, seed = 7, maxPixels = 16_000_000) => {
  let src = cache.get(url);
  if (!src) { src = /\.dng$/i.test(url) ? await loadDng(url, maxPixels) : await loadImage(url); cache.set(url, src); }
  if (!renderer) { canvas = document.createElement("canvas"); renderer = new LabRenderer(canvas); }
  const { width, height } = src.canvas;
  renderer.setImage(src.canvas as any, width, height);
  const p = { ...DEFAULT_PARAMS, ...pickLook(DEFAULT_PARAMS, look), ...src.base, ...extra };
  // Light leaks add exposure above source white: the headroom LUT, as Develop uses
  const head = needsHeadLut(p as any) ? { data: bakeHeadLut(p as any, null, 33), size: 33 } : null;
  renderer.setLut(bakeLut(p as any, null, 33), 33, head);
  const ts = textureState(p as any, { video: false });
  renderer.render({ ...ts, crop: [0, 0, 1, 1], device: null, seed } as any, width, height);
  return canvas.toDataURL("image/png");
};
(window as any).ready = true;
