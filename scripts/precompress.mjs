// After `vite build`: write a .br (Brotli) and a .gz (gzip) copy next to every
// text file in dist/public, so the server can send the small copy to browsers
// that accept it (server/utils/precompressed.ts). No runtime CPU spent on it.
//
//   node scripts/precompress.mjs [dir]
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";

const ROOT = path.resolve(process.argv[2] || "dist/public");
const TEXT = /\.(js|mjs|css|html|svg|json|txt|xml|map|wasm)$/i;
const MIN = 1024;

let files = 0, before = 0, after = 0;
function walk(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { walk(p); continue; }
    if (!TEXT.test(e.name)) continue;
    const buf = fs.readFileSync(p);
    if (buf.length < MIN) continue;
    const br = zlib.brotliCompressSync(buf, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 11, [zlib.constants.BROTLI_PARAM_SIZE_HINT]: buf.length } });
    const gz = zlib.gzipSync(buf, { level: 9 });
    // Only keep a copy that's actually smaller
    if (br.length < buf.length) fs.writeFileSync(p + ".br", br);
    if (gz.length < buf.length) fs.writeFileSync(p + ".gz", gz);
    files++; before += buf.length; after += Math.min(br.length, buf.length);
  }
}
if (!fs.existsSync(ROOT)) { console.error(`precompress: ${ROOT} doesn't exist (build the client first)`); process.exit(1); }
walk(ROOT);
console.log(`precompress: ${files} files, ${(before / 1048576).toFixed(2)} MB -> ${(after / 1048576).toFixed(2)} MB with Brotli`);
