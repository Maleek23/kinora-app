/**
 * Pre-renders the landing's Tokyo frames through Kinora's engine at full size,
 * so the hero and contact sheet are sharp on 3x screens and show instantly.
 * Same engine as the app (bakeLut + sampleCustom, 65³ grid).
 *
 *   npx tsx scripts/landing/render-tokyo.ts
 */
import sharp from "sharp";
import { DEFAULT_PARAMS, bakeLut, sampleCustom, type CustomLut } from "../../client/src/lib/lab/pipeline";

const DIR = "client/public/media/landing";
const JOBS: [src: string, look: string, out: string][] = [
  ["tokyo-tower-a-2400", "film-500t", "tokyo-tower-a-n500t-2400"],
  ...["kinora-k1", "film-160s", "film-500t", "film-g200", "film-e100", "film-v50"].map(
    (l) => ["tokyo-street-b-1280", l, `tokyo-street-b-${l}-1280`] as [string, string, string]),
];

for (const [src, look, out] of JOBS) {
  const t0 = Date.now();
  const { data, info } = await sharp(`${DIR}/${src}.webp`).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const lut: CustomLut = { size: 65, data: bakeLut({ ...DEFAULT_PARAMS, look }, null, 65), title: look };
  const px = Buffer.alloc(data.length);
  for (let i = 0; i < data.length; i += 3) {
    const v = sampleCustom(lut, [data[i] / 255, data[i + 1] / 255, data[i + 2] / 255]);
    px[i] = Math.round(Math.min(1, Math.max(0, v[0])) * 255);
    px[i + 1] = Math.round(Math.min(1, Math.max(0, v[1])) * 255);
    px[i + 2] = Math.round(Math.min(1, Math.max(0, v[2])) * 255);
  }
  await sharp(px, { raw: { width: info.width, height: info.height, channels: 3 } }).webp({ quality: 84 }).toFile(`${DIR}/${out}.webp`);
  console.log(out, `${info.width}x${info.height}`, `${Date.now() - t0}ms`);
}
