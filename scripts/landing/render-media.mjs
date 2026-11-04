/**
 * Renders every picture on the landing page with the real Kinora engine.
 *
 *   npm run landing:media            (= node scripts/landing/render-media.mjs)
 *
 * One command, start to finish: it downloads the licensed sources, renders
 * them through the same look LUT (film simulator + grade) and WebGL texture
 * pass (grain, halation, edge burn, skin protect) that Develop uses, in
 * headless Chromium, encodes responsive AVIF / WebP / JPEG sets into
 * client/public/media/landing, writes client/src/pages/info/landing-media.ts
 * (sizes for width/height and srcset), and deletes the downloads again.
 * Nothing is retouched; images are only cropped, resized and encoded.
 *
 * Sources (all licensed for this use, credited on the page):
 *  - "Tears of Steel" 4K masters: 4096x1714 16-bit TIFF frames from
 *    media.xiph.org/tearsofsteel/tearsofsteel-4k-tiff, (CC) Blender Foundation,
 *    mango.blender.org, CC BY 3.0. One ~40 MB frame per picture, not the film.
 *  - RAW: DNG files from raw.pixls.us, each released CC0 (public domain) by its
 *    uploader. The sha256 of every file is checked against the site's listing,
 *    and the DNG is decoded by Kinora's own decoder (client/src/lib/lab/dng.ts).
 *
 * Options:
 *   --cache <dir>   where downloads and intermediate PNGs go (default: OS temp)
 *   --only <prefix> render only outputs whose name starts with <prefix>
 *   --keep          keep the downloaded TIFF/DNG files (for quick re-runs)
 *
 * Needs: network access, Playwright + Chromium (looked up in NODE_PATH,
 * /opt/node-tools/node_modules, then the project), sharp and esbuild (project
 * dependencies). Re-run after any engine change; the page picks the new files up.
 */
import { createRequire } from "node:module";
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const require = createRequire(path.join(ROOT, "package.json"));
const sharp = require("sharp");
const esbuild = require("esbuild");
const { chromium } = (() => {
  for (const p of [process.env.NODE_PATH, "/opt/node-tools/node_modules"].filter(Boolean).flatMap(s => s.split(":"))) {
    try { return createRequire(path.join(p, "x.js"))("playwright"); } catch { /* try next */ }
  }
  return require("playwright");
})();

const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const CACHE = path.resolve(arg("--cache", path.join(os.tmpdir(), "kinora-landing-src")));
const ONLY = arg("--only", "");
const KEEP = process.argv.includes("--keep");
const OUT = path.join(ROOT, "client/public/media/landing");
const MANIFEST = path.join(ROOT, "client/src/pages/info/landing-media.ts");
fs.mkdirSync(CACHE, { recursive: true });
fs.mkdirSync(OUT, { recursive: true });

// ---------------------------------------------------------------- sources
const TOS = "https://media.xiph.org/tearsofsteel/tearsofsteel-4k-tiff/graded_edit_";
/** Tears of Steel frame numbers (24 fps from the start of the film). */
const FRAMES = { bridge: 721, trio: 4753, canal: 6769, lamp: 8785, closeup: 9937 };
/** CC0 DNGs from raw.pixls.us: file id, path and the sha256 the site lists. */
const RAWS = {
  tallinn: { id: 3009, file: "Hasselblad - L1D-20c - 16bit (3:2).DNG", camera: "Hasselblad L1D-20c", sha256: null },
  dunes: { id: 3115, file: "Ricoh - GR III - 14bit (3:2).DNG", camera: "Ricoh GR III", sha256: null },
  cellar: { id: 6697, file: "Samsung - Galaxy S23 - 4:3.dng", camera: "Samsung Galaxy S23", sha256: null },
};

async function download(url, dest) {
  if (fs.existsSync(dest)) return;
  for (let attempt = 1; ; attempt++) {
    try {
      const r = await fetch(url);
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      fs.writeFileSync(dest + ".part", Buffer.from(await r.arrayBuffer()));
      fs.renameSync(dest + ".part", dest);
      return;
    } catch (e) {
      if (attempt >= 4) throw new Error(`download failed: ${url}: ${e.message}`);
      await new Promise(res => setTimeout(res, 2000 * attempt));
    }
  }
}

const downloads = [];
for (const [name, n] of Object.entries(FRAMES)) {
  const png = path.join(CACHE, `${name}.png`);
  if (fs.existsSync(png)) continue;
  const tif = path.join(CACHE, `${name}.tif`);
  await download(`${TOS}${String(n).padStart(5, "0")}.tif`, tif);
  await sharp(tif).toColourspace("srgb").png({ compressionLevel: 3 }).toFile(png); // 16-bit sRGB master -> 8-bit PNG
  fs.rmSync(tif);
  console.log("frame", name, n);
}

// The site's own listing gives each file's licence and checksum: use both.
const listing = await (async () => {
  for (let attempt = 1; ; attempt++) {
    try { return (await (await fetch("https://raw.pixls.us/json/getrepository.php?set=all")).json()).data; }
    catch (e) { if (attempt >= 4) throw e; await new Promise(res => setTimeout(res, 2000 * attempt)); }
  }
})();
for (const [name, r] of Object.entries(RAWS)) {
  const row = listing.find(x => x[7].includes(`getfile.php/${r.id}/`));
  if (!row) throw new Error(`raw.pixls.us no longer lists file ${r.id}`);
  if (!row[5].includes("publicdomain/zero")) throw new Error(`raw.pixls.us file ${r.id} is no longer CC0`);
  r.sha256 = row[7].match(/([0-9a-f]{64})/)[1];
  const dest = path.join(CACHE, `${name}.dng`);
  await download(`https://raw.pixls.us/getfile.php/${r.id}/nice/${encodeURIComponent(r.file)}`, dest);
  const h = crypto.createHash("sha256").update(fs.readFileSync(dest)).digest("hex");
  if (h !== r.sha256) { fs.rmSync(dest); throw new Error(`${name}.dng checksum mismatch`); }
  downloads.push(dest);
}

// ---------------------------------------------------------------- what to render
const jobs = [];
/** out: base name; img: source file in CACHE; look + extra: Lab params; enc: encode plan. */
const job = (out, img, look, extra, enc) => jobs.push({ out, img, look, extra, enc });
const copy = (out, img, enc) => jobs.push({ out, img, copy: true, enc });

const FULL = ["avif", "webp", "jpg"];
// Hero: the house look on the lamp-lit interior, full-bleed, plus a portrait crop for phones
job("hero", "lamp.png", "kinora-k1", { halation: 0.45, grain: 0.22 }, [
  { widths: [1024, 1600, 2400, 3200], fmts: FULL, jpgWidths: [1600, 2400] },
  { suffix: "-tall", crop: { left: 1880, top: 0, width: 1240, height: 1714 }, widths: [720, 1240], fmts: FULL },
]);
// Live darkroom sources: the in-page WebGL renderer develops these, so they stay clean (high quality WebP)
for (const f of Object.keys(FRAMES)) copy(`src-${f}`, `${f}.png`, [{ widths: [1280, 2048], fmts: ["webp"], q: 90 }]);
// Without WebGL the darkroom shows one finished render per frame
const FALLBACK = { lamp: "kinora-k1", canal: "film-p400", bridge: "kinora-k1", closeup: "film-p400", trio: "film-500t" };
for (const [f, l] of Object.entries(FALLBACK)) job(`fb-${f}`, `${f}.png`, l, {}, [{ widths: [1280], fmts: ["webp"] }]);
// RAW in, film out: Kinora Neutral (a straight development of the RAW) next to a film look
const RAW_LOOKS = { tallinn: ["kinora-k1", {}], dunes: ["film-p400", {}], cellar: ["film-m250", {}] };
const RAW_ENC = [{ native: true, widths: [800, 1280, 2048], fmts: ["avif", "webp"], jpgWidths: [1280], fmts2: ["jpg"] }];
for (const [r, [look, extra]] of Object.entries(RAW_LOOKS)) {
  job(`raw-${r}-before`, `${r}.dng`, "neutral", { grain: 0, halation: 0 }, RAW_ENC);
  job(`raw-${r}-after`, `${r}.dng`, look, extra, RAW_ENC);
}
// Looks library: one real render per family, plus film stocks (portrait crops)
const LIB = [
  ["style-teal-orange", "canal"], ["film-250d", "canal"], ["style-golden-hour", "bridge", 0.75], ["style-lith", "closeup"],
  ["style-ccd", "canal"], ["film-inst", "trio"], ["style-editorial", "closeup"], ["style-day-night", "bridge"],
  ["style-airy-japanese", "canal"], ["film-m400", "lamp"], ["style-pastel", "bridge", 0.75], ["style-expired", "bridge"],
  ["film-k64", "canal"], ["style-sodium", "lamp"], ["style-vhs", "trio"], ["film-e100", "bridge", 0.75],
  ["style-cyanotype", "canal"], ["film-p160", "closeup"],
];
/** Where the subject sits across each frame (0..1), for the portrait crops. */
const FOCUS = { bridge: 0.27, canal: 0.4, trio: 0.5, closeup: 0.74, lamp: 0.57 };
for (const [l, ph, f] of LIB) job(`lib-${l}`, `${ph}.png`, l, {}, [{ aspect: 4 / 5, focus: f ?? FOCUS[ph], widths: [560], fmts: FULL }]);
// Shoot: the viewfinder crop, one per stop on the look dial
const DIAL = ["kinora-k1", "film-500t", "film-p400", "film-v50", "film-inst", "film-m250"];
for (const l of DIAL) job(`shoot-${l}`, "canal.png", l, {}, [{ crop: { left: 1163, top: 0, width: 960, height: 1714 }, widths: [600], fmts: FULL }]);

// ---------------------------------------------------------------- render
const build = path.join(CACHE, "harness.js");
await esbuild.build({
  entryPoints: [path.join(ROOT, "scripts/landing/harness.ts")], bundle: true, format: "iife", outfile: build,
  alias: { "@": path.join(ROOT, "client/src"), "@shared": path.join(ROOT, "shared") }, logLevel: "warning",
});
fs.writeFileSync(path.join(CACHE, "index.html"), '<!doctype html><script src="harness.js"></script>');
const server = http.createServer((req, res) => {
  const f = path.join(CACHE, decodeURIComponent(req.url.split("?")[0]));
  if (!f.startsWith(CACHE) || !fs.existsSync(f)) { res.writeHead(404).end(); return; }
  const type = f.endsWith(".html") ? "text/html" : f.endsWith(".js") ? "text/javascript" : f.endsWith(".png") ? "image/png" : "application/octet-stream";
  res.writeHead(200, { "content-type": type });
  fs.createReadStream(f).pipe(res);
}).listen(0);
const port = server.address().port;

const browser = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
const page = await browser.newPage();
const errors = [];
page.on("pageerror", e => errors.push(e.message));
await page.goto(`http://127.0.0.1:${port}/index.html`);
await page.waitForFunction(() => window.ready);
page.setDefaultTimeout(600_000);

const Q = { avif: 60, webp: 82, jpg: 82 };
const manifest = {};
const written = new Set();
async function encode(buf, enc, out) {
  for (const e of enc) {
    let img = sharp(buf);
    const meta = await sharp(buf).metadata();
    let w0 = meta.width, h0 = meta.height;
    if (e.crop) { img = img.extract(e.crop); w0 = e.crop.width; h0 = e.crop.height; }
    if (e.aspect) {
      const w = Math.round(h0 * e.aspect);
      const left = Math.round(Math.min(w0 - w, Math.max(0, (e.focus ?? 0.5) * w0 - w / 2)));
      img = img.extract({ left, top: 0, width: w, height: h0 }); w0 = w;
    }
    const base = await img.png({ compressionLevel: 1 }).toBuffer();
    const name = out + (e.suffix ?? "");
    const widths = e.widths.filter(w => w <= w0);
    if (!widths.length || (e.native && widths[widths.length - 1] < w0)) widths.push(w0); // native: keep the full decoded size (the loupe shows it at 100%)
    const plan = [...e.fmts.flatMap(f => (f === "jpg" && e.jpgWidths ? e.jpgWidths : widths).map(w => [f, w])),
      ...(e.fmts2 ?? []).flatMap(f => (e.jpgWidths ?? widths).map(w => [f, w]))];
    const fmts = {};
    for (const [f, w] of plan) {
      const r = sharp(base).resize({ width: w, kernel: "lanczos3" });
      const q = e.q ?? Q[f];
      const file = `${name}-${w}.${f}`;
      if (f === "avif") await r.avif({ quality: q, effort: 5, chromaSubsampling: "4:4:4" }).toFile(path.join(OUT, file));
      else if (f === "webp") await r.webp({ quality: q, effort: 5, smartSubsample: true }).toFile(path.join(OUT, file));
      else await r.jpeg({ quality: q, mozjpeg: true }).toFile(path.join(OUT, file));
      written.add(file);
      (fmts[f] ??= []).push(w);
    }
    manifest[name] = { w: w0, h: h0, fmts };
  }
}

let n = 0;
for (const j of jobs) {
  if (ONLY && !j.out.startsWith(ONLY)) continue;
  const src = path.join(CACHE, j.img);
  if (j.copy) { await encode(fs.readFileSync(src), j.enc, j.out); n++; continue; }
  const url = await page.evaluate(([u, l, e]) => window.renderLook(u, l, e), [`/${j.img}`, j.look, j.extra]);
  await encode(Buffer.from(url.split(",")[1], "base64"), j.enc, j.out);
  if (++n % 5 === 0) console.log(n, "rendered");
}
await browser.close();
server.close();
if (errors.length) { console.error("browser errors:", errors.slice(0, 5)); process.exitCode = 1; }

// Manifest: merge with what a partial (--only) run left alone
let prev = {};
try { prev = JSON.parse(fs.readFileSync(MANIFEST, "utf8").split("MEDIA = ")[1].split(" as const")[0]); } catch { /* first run */ }
const all = ONLY ? { ...prev, ...manifest } : manifest;
fs.writeFileSync(MANIFEST, `// Generated by scripts/landing/render-media.mjs. Do not edit by hand.
// Natural size and encoded widths of every landing picture (client/public/media/landing).
export const MEDIA = ${JSON.stringify(all)} as const;
export const RAW_SOURCES = ${JSON.stringify(Object.fromEntries(Object.entries(RAWS).map(([k, r]) => [k, { camera: r.camera, url: `https://raw.pixls.us/getfile.php/${r.id}/nice/${encodeURIComponent(r.file)}`, sha256: r.sha256 }])))} as const;
export const TOS_FRAMES = ${JSON.stringify(FRAMES)} as const;
`);
// A full run replaces the folder's contents
if (!ONLY) for (const f of fs.readdirSync(OUT)) if (!written.has(f)) fs.rmSync(path.join(OUT, f));
if (!KEEP) for (const f of downloads) fs.rmSync(f, { force: true });
const bytes = fs.readdirSync(OUT).reduce((s, f) => s + fs.statSync(path.join(OUT, f)).size, 0);
console.log(`${n} pictures, ${fs.readdirSync(OUT).length} files, ${(bytes / 1e6).toFixed(2)} MB in client/public/media/landing`);
