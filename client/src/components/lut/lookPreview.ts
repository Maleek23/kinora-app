/**
 * Try a look on any photo in the browser: decode, apply a 3D LUT with
 * trilinear sampling at a chosen strength, and re-export the LUT as .cube at
 * any size. Pure canvas + CPU so it runs everywhere (including the artifact).
 */
import { parseCube, sampleCustom, type CustomLut, type Vec3 } from "@/lib/lab/pipeline";

export type { CustomLut };

export const cubeToLut = (text: string, title = "Kinora Look"): CustomLut => parseCube(text, title);

/** Decode an image (File, Blob or URL) to ImageData, long edge ≤ maxEdge. */
export async function decodeImage(src: Blob | string, maxEdge = 1400): Promise<ImageData> {
  const blob = typeof src === "string" ? await (await fetch(src)).blob() : src;
  const bmp = await createImageBitmap(blob, { imageOrientation: "from-image" } as ImageBitmapOptions);
  const k = Math.min(1, maxEdge / Math.max(bmp.width, bmp.height));
  const w = Math.max(1, Math.round(bmp.width * k)), h = Math.max(1, Math.round(bmp.height * k));
  const c = document.createElement("canvas"); c.width = w; c.height = h;
  const ctx = c.getContext("2d", { willReadFrequently: true })!;
  ctx.drawImage(bmp, 0, 0, w, h); bmp.close?.();
  return ctx.getImageData(0, 0, w, h);
}

/** Apply a LUT to pixels. strength 0 = untouched, 1 = full look. */
export function applyLut(img: ImageData, lut: CustomLut, strength = 1): ImageData {
  const out = new ImageData(img.width, img.height), s = img.data, d = out.data;
  const memo = new Map<number, Vec3>();
  for (let i = 0; i < s.length; i += 4) {
    const key = (s[i] << 16) | (s[i + 1] << 8) | s[i + 2];
    let v = memo.get(key);
    if (!v) { v = sampleCustom(lut, [s[i] / 255, s[i + 1] / 255, s[i + 2] / 255]); memo.set(key, v); }
    d[i] = (s[i] + (v[0] * 255 - s[i]) * strength);
    d[i + 1] = (s[i + 1] + (v[1] * 255 - s[i + 1]) * strength);
    d[i + 2] = (s[i + 2] + (v[2] * 255 - s[i + 2]) * strength);
    d[i + 3] = 255;
  }
  return out;
}

export function toDataUrl(img: ImageData, quality = 0.88): string {
  const c = document.createElement("canvas"); c.width = img.width; c.height = img.height;
  c.getContext("2d")!.putImageData(img, 0, 0);
  return c.toDataURL("image/jpeg", quality);
}

/** The LUT as .cube text at `size` points, with strength baked in. */
export function writeCube(lut: CustomLut, size: number, strength: number, title: string): string {
  const st = 1 / (size - 1), lines = [
    `# ${title}`, "# Made with Kinora Look Lab. Input and output: Rec.709 / sRGB video.",
    `TITLE "${title.replace(/"/g, "'")}"`, `LUT_3D_SIZE ${size}`, "DOMAIN_MIN 0.0 0.0 0.0", "DOMAIN_MAX 1.0 1.0 1.0",
  ];
  for (let b = 0; b < size; b++) for (let g = 0; g < size; g++) for (let r = 0; r < size; r++) {
    const c: Vec3 = [r * st, g * st, b * st], v = sampleCustom(lut, c);
    lines.push(c.map((x, k) => (x + (v[k] - x) * strength).toFixed(6)).join(" "));
  }
  return lines.join("\n") + "\n";
}

/** Bake strength into a LUT (for handing the look to Develop). */
export function bakeStrength(lut: CustomLut, strength: number): CustomLut {
  const n = lut.size, st = 1 / (n - 1), data = new Float32Array(lut.data.length);
  for (let b = 0, i = 0; b < n; b++) for (let g = 0; g < n; g++) for (let r = 0; r < n; r++, i += 3) {
    const c = [r * st, g * st, b * st];
    for (let k = 0; k < 3; k++) data[i + k] = c[k] + (lut.data[i + k] - c[k]) * strength;
  }
  return { size: n, data, title: lut.title };
}
