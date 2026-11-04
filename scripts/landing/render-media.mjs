/**
 * Renders the landing page's images with the real Kinora engine.
 *
 * Every "after" picture on the landing page comes out of this script: the
 * source frame goes through the same look LUT (film simulator + grade) and
 * the same WebGL texture pass (grain, halation, edge burn, skin protect) that
 * Develop uses, in headless Chromium. Nothing is retouched afterwards; images
 * are only cropped, resized and encoded as WebP.
 *
 * Source frames: "Tears of Steel" (CC BY 3.0, (c) Blender Foundation,
 * mango.blender.org), read straight from Blender's download server (the
 * 1920-wide master inside a stored zip, so ffmpeg can seek it over HTTP).
 *
 *   node scripts/landing/render-media.mjs [--frames <cache dir>] [--only <prefix>]
 *
 * Needs: system ffmpeg (with https), Playwright + Chromium (not a project
 * dependency; set NODE_PATH to where it is installed), and network access the
 * first time (frames are cached).
 */
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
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
const CACHE = arg("--frames", path.join(os.tmpdir(), "kinora-landing-frames"));
const ONLY = arg("--only", "");
const OUT = path.join(ROOT, "client/public/media/landing");
fs.mkdirSync(CACHE, { recursive: true });
fs.mkdirSync(OUT, { recursive: true });

// ---------------------------------------------------------------- source frames
const TOS = "subfile,,start,73,end,738876511,,:https://download.blender.org/demo/movies/ToS/ToS-4k-1920.mov.zip";
const FRAMES = { bridge: 30, lamp: 366, closeup: 414, canal: 282, trio: 198 };
for (const [name, t] of Object.entries(FRAMES)) {
  const f = path.join(CACHE, `${name}.png`);
  if (fs.existsSync(f)) continue;
  execFileSync("ffmpeg", ["-hide_banner", "-loglevel", "error", "-protocol_whitelist", "file,https,tls,tcp,subfile,crypto",
    "-ss", String(t), "-i", TOS, "-frames:v", "1", "-y", f]);
  console.log("frame", name);
}

// ---------------------------------------------------------------- what to render
/** Looks offered in the comparison (id in pipeline.ts LOOKS). */
const LOOKS = ["kinora-k1", "film-500t", "film-p400", "film-v50", "film-m250", "style-bleach"];
/** Print Lab: negatives x prints, on the daylight cine look. */
const NEGS = ["kodak5207", "kodak5219", "kodakPortra400"];
const PRINTS = ["kodak2383", "fuji3513di", "scan"];
const PHOTOS = ["bridge", "lamp", "closeup", "canal"];

const jobs = [];
const job = (out, img, look, extra = {}, post = {}) => jobs.push({ out, img, look, extra, post });
const W = { width: 1440 };
for (const ph of PHOTOS) {
  jobs.push({ out: `${ph}-source`, img: ph, copy: true, post: W });
  for (const l of LOOKS) job(`${ph}-${l}`, ph, l, {}, W);
  for (const n of NEGS) for (const p of PRINTS) job(`${ph}-pl-${n}-${p}`, ph, "film-250d", { printNeg: n, printStock: p }, W);
}
// Hero: the house look on the lamp-lit interior
job("hero", "lamp", "kinora-k1", { halation: 0.45, grain: 0.25 }, { width: 1920 });
job("hero-960", "lamp", "kinora-k1", { halation: 0.45, grain: 0.25 }, { width: 960 });
// Texture: off vs on, everything else identical
const face = { left: 880, top: 150, width: 1000, height: 417 };
job("fx-grain-off", "closeup", "kinora-k1", { grain: 0, halation: 0 }, { crop: face });
job("fx-grain-on", "closeup", "kinora-k1", { grain: 0.6, gauge: "16", halation: 0 }, { crop: face });
job("fx-halation-off", "trio", "film-500t", { halation: 0, grain: 0 }, W);
job("fx-halation-on", "trio", "film-500t", { halation: 1, halationRadius: 0.7, grain: 0 }, W);
job("fx-burn-off", "bridge", "kinora-k1", { leak: 0 }, W);
job("fx-burn-on", "bridge", "kinora-k1", { leak: 0.9, leakType: "burn", leakEdge: "right", leakSize: 0.9, leakPos: 0.45 }, W);
job("fx-skin-off", "closeup", "style-cross", { skinProtect: 0 }, W);
job("fx-skin-on", "closeup", "style-cross", { skinProtect: 1 }, W);
// Looks library: one real thumbnail per family, plus film stocks
const LIB = [
  ["style-expired", "bridge"], ["style-teal-orange", "canal"], ["style-day-night", "bridge"], ["style-ccd", "canal"],
  ["style-vhs", "trio"], ["style-editorial", "closeup"], ["style-pastel", "bridge", 0.75], ["style-airy-japanese", "canal"],
  ["style-golden-hour", "bridge", 0.75], ["style-sodium", "lamp"], ["style-cyanotype", "canal"], ["style-lith", "closeup"],
  ["film-250d", "canal"], ["film-e100", "bridge", 0.75], ["film-inst", "trio"], ["film-m400", "lamp"],
  ["film-k64", "canal"], ["film-p160", "closeup"],
];
/** Where the subject sits across each frame (0..1), for the portrait crops. */
const FOCUS = { bridge: 0.27, canal: 0.4, trio: 0.5, closeup: 0.74, lamp: 0.57 };
for (const [l, ph, f] of LIB) job(`lib-${l}`, ph, l, {}, { width: 560, aspect: 4 / 5, focus: f ?? FOCUS[ph] });
// Shoot: a phone-shaped crop, as the viewfinder would show it
job("shoot", "canal", "film-p400", {}, { crop: { left: 545, top: 0, width: 450, height: 800 } });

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
  res.writeHead(200, { "content-type": f.endsWith(".html") ? "text/html" : f.endsWith(".js") ? "text/javascript" : "image/png" });
  fs.createReadStream(f).pipe(res);
}).listen(0);
const port = server.address().port;

const browser = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
const page = await browser.newPage();
const errors = [];
page.on("pageerror", e => errors.push(e.message));
await page.goto(`http://127.0.0.1:${port}/index.html`);
await page.waitForFunction(() => window.ready);

async function encode(buf, post, out) {
  let img = sharp(buf);
  if (post.crop) img = img.extract(post.crop);
  if (post.aspect) {
    const m = await sharp(buf).metadata();
    const h = m.height, w = Math.round(h * post.aspect);
    const left = Math.round(Math.min(m.width - w, Math.max(0, (post.focus ?? 0.5) * m.width - w / 2)));
    img = img.extract({ left, top: 0, width: w, height: h });
  }
  if (post.width) img = img.resize({ width: post.width });
  await img.webp({ quality: 76, effort: 5 }).toFile(path.join(OUT, `${out}.webp`));
}

let n = 0;
for (const j of jobs) {
  if (ONLY && !j.out.startsWith(ONLY)) continue;
  const src = path.join(CACHE, `${j.img}.png`);
  if (j.copy) { await encode(fs.readFileSync(src), j.post, j.out); n++; continue; }
  const url = await page.evaluate(([u, l, e]) => window.renderLook(u, l, e), [`/${j.img}.png`, j.look, j.extra]);
  await encode(Buffer.from(url.split(",")[1], "base64"), j.post, j.out);
  if (++n % 10 === 0) console.log(n, "rendered");
}
await browser.close();
server.close();
if (errors.length) { console.error("browser errors:", errors.slice(0, 5)); process.exitCode = 1; }
const bytes = fs.readdirSync(OUT).reduce((s, f) => s + fs.statSync(path.join(OUT, f)).size, 0);
console.log(`${n} images, ${(bytes / 1e6).toFixed(2)} MB in client/public/media/landing`);
