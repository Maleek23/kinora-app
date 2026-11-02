/** Writes an identity .cube, to separate interpolation differences from pipeline differences. */
import fs from "node:fs/promises";
import path from "node:path";
import { writeCube, type Lut3D } from "../packages/color-core/src/index";

const N = 17;
const data = new Float64Array(N * N * N * 3);
let i = 0;
for (let b = 0; b < N; b++) {
  for (let g = 0; g < N; g++) {
    for (let r = 0; r < N; r++) {
      data[i++] = r / (N - 1);
      data[i++] = g / (N - 1);
      data[i++] = b / (N - 1);
    }
  }
}
const lut: Lut3D = { size: N, data };
const out = path.resolve(process.argv[2] || "attached_assets/video_test/identity.cube");
await fs.mkdir(path.dirname(out), { recursive: true });
await fs.writeFile(out, writeCube(lut, { title: "Identity" }), "utf8");
console.log("written:", out);
