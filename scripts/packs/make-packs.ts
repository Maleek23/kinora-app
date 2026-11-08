/**
 * Kinora's LUT packs, baked from the current engine with the app's own export
 * code (pipeline.ts bakeLut/writeCube, logexport.ts bakeLogLut/writeLogCube):
 *
 *   npm run packs -- resolve   --out <folder>   Kinora-Resolve-Pack.zip + Kinora-DJI-Action5-Pack.zip
 *   npm run packs -- cineprint --out <folder>   Kinora-Cine-Print-Pack.zip (+ contact sheet)
 *   npm run packs -- all       --out <folder>
 *
 * Options:
 *   --out <dir>       where the pack folders and zips go (default dist/packs)
 *   --testset <dir>   photos for the Cine Print distinctness check (PNG/JPEG/WebP;
 *                     an optional meta.json {"name": {"gain": n}} gives a RAW
 *                     preview's exposure gain). Default: the contact-sheet photos.
 *   --sheet <dir>     pictures for the Cine Print contact sheet: <dir>/sheet.json
 *                     {"images": [{"file": "a.png", "label": "Skin"}], "credits": "..."}
 *                     (files relative to <dir>; only CC0 / CC BY pictures, since the
 *                     sheet ships inside the pack). Default: the frames listed below.
 *   --no-zip          leave the folders, skip the zips
 *   --split           also zip the Cine Print pack once per input (Rec.709, Apple Log,
 *                     DJI, DaVinci Intermediate, DWG), named as in shared/tiers.ts, so
 *                     buyers can download only what they shoot. The .cube files are
 *                     the same; only the packaging differs.
 *   --clean           delete the unzipped folders once the zips are written
 *
 * Every .cube is checked against the engine after it is written (realistic
 * colours encoded for its input; DWG cubes through Resolve's output transform),
 * and the READ MEs quote those numbers. Re-run after any engine change. Needs
 * the `zip` command (Info-ZIP) for the archives.
 */
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import sharp from "sharp";
import { DEFAULT_PARAMS, LOOKS, bakeLut, lookOnly, pickLook, srgbToLab, transform, transformScene, writeCube, type LabParams, type Vec3 } from "../../client/src/lib/lab/pipeline";
import { LOG_SPACES, dwgIntermediateToRec709g24, logToScene, srgbToRec709g24, type LogSpace } from "../../client/src/lib/lab/logspaces";
import { bakeLogLut, shortName, writeLogCube, type LogLutOutput } from "../../client/src/lib/lab/logexport";
import { CINE_PRINT_PACK } from "../../client/src/lib/lab/styles";
import { applyLut, deltaE2000, readCube, rgbToLab, type Lut3D } from "../../packages/color-core/src/index";
import { encodeColour } from "../validation/kit";
import { ONE_TIME } from "../../shared/tiers";
import { cinePrintReadme, djiReadme, resolveReadme, type Checks, type CineInput, type LookLine } from "./readmes";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "../..");
const args = process.argv.slice(2);
const opt = (k: string) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : undefined; };
const FLAGS = ["--no-zip", "--split", "--clean"];
const WHAT = args.find((a, i) => !a.startsWith("--") && !(i > 0 && args[i - 1].startsWith("--") && !FLAGS.includes(args[i - 1]))) ?? "all";
const OUT = path.resolve(opt("--out") ?? path.join(ROOT, "dist/packs"));
const ZIP = !args.includes("--no-zip");
const SPLIT = args.includes("--split");
const CLEAN = args.includes("--clean");
const DATE = new Date().toISOString().slice(0, 10);
const space = (id: string) => LOG_SPACES.find(s => s.id === id)!;

// ------------------------------------------------------------------ baking and checking

const lookById = (id: string) => { const l = LOOKS.find(x => x.id === id); if (!l) throw new Error(`unknown look ${id}`); return l; };
/** The look exactly as picking it in Develop sets it up, minus the photo's own metadata. */
const paramsFor = (id: string) => lookOnly({ ...DEFAULT_PARAMS, ...pickLook(DEFAULT_PARAMS, id) } as LabParams);

/** One input of a pack: what the .cube expects and how Kinora bakes it. */
interface Input { space: LogSpace | null; output?: LogLutOutput }

async function bakeText(p: LabParams, name: string, inp: Input, size: number): Promise<string> {
  if (!inp.space) return writeCube(bakeLut(p, null, size), size, name);                        // Develop > Export > Cube LUT
  const out = inp.output ?? "rec709g24";                                                         // Develop > Export > LUT for DaVinci Resolve
  return writeLogCube(await bakeLogLut(p, null, inp.space, size, undefined, out), size, name, inp.space, out);
}

/** Seeded random so the checks are repeatable. */
const rng = (seed: number) => () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
/** Realistic display colours (Rec.709 code values): a grey ramp plus random colours away from the extremes. */
const SAMPLES: Vec3[] = (() => {
  const r = rng(7), out: Vec3[] = [];
  for (let i = 0; i <= 20; i++) out.push([i / 20, i / 20, i / 20]);
  for (let i = 0; i < 500; i++) out.push([0.03 + 0.94 * r(), 0.03 + 0.94 * r(), 0.03 + 0.94 * r()]);
  return out;
})();

/** Kinora's own answer for one input code value (no LUT), as Rec.709 Gamma 2.4 (log) or display code (Rec.709 video). */
function engine(p: LabParams, inp: Input, c: Vec3): Vec3 {
  if (!inp.space) return transform(c, p, null) as Vec3;
  return transformScene(logToScene(inp.space, c), p, null).map(srgbToRec709g24) as Vec3;
}

interface Stat { de: number[]; dwgCode: number; simple: Map<string, Lut3D> }
const newStat = (): Stat => ({ de: [], dwgCode: 0, simple: new Map() });
/**
 * Compare a written .cube with the engine. A Color Managed (DWG) cube is also
 * checked node by node against the Simple cube of the same input and size
 * (baked just before it): through Resolve's DWG -> Rec.709 Gamma 2.4 output
 * transform it must give the Simple cube's values back.
 */
function checkCube(text: string, p: LabParams, inp: Input, st: Stat) {
  const lut: Lut3D = readCube(text).lut;
  const key = `${inp.space?.id}:${lut.size}`;
  if (inp.output === "dwg") {
    const simple = st.simple.get(key);
    if (!simple) throw new Error(`no Simple cube to compare ${key} with`);
    for (let i = 0; i < lut.data.length; i += 3) {
      const o = dwgIntermediateToRec709g24([lut.data[i], lut.data[i + 1], lut.data[i + 2]]);
      for (let k = 0; k < 3; k++) st.dwgCode = Math.max(st.dwgCode, Math.abs(o[k] - simple.data[i + k]));
    }
  } else if (inp.space) st.simple.set(key, lut);
  for (const s of SAMPLES) {
    const c = encodeColour(s, inp.space) as Vec3;
    const want = engine(p, inp, c);
    let got = applyLut(lut, c) as Vec3;
    if (inp.output === "dwg") got = dwgIntermediateToRec709g24(got) as Vec3;
    st.de.push(deltaE2000(rgbToLab(got), rgbToLab(want)));
  }
}
const summarise = (st: Stat, grey: Grey | null): Checks => {
  const d = [...st.de].sort((a, b) => a - b);
  return { meanDe: d.reduce((a, b) => a + b, 0) / d.length, p99De: d[Math.floor(d.length * 0.99)], maxDe: d[d.length - 1], dwgCode: st.dwgCode,
    greyMid: grey?.mid ?? 0, greyTints: grey?.tints ?? [] };
};

/** Mid grey's largest |a*| or |b*| over the looks, and which looks tint greys away from mid grey (on purpose). */
interface Grey { mid: number; tints: string[] }
function greyCheck(looks: { name: string; p: LabParams }[]): Grey {
  let mid = 0; const tints: { name: string; m: number; at: string }[] = [];
  for (const { name, p } of looks) {
    let m = 0, at = "";
    for (let s = -4; s <= 4; s += 0.5) {
      const g = 0.18 * 2 ** s;
      const lab = srgbToLab(transformScene([g, g, g], p, null).map(v => Math.min(1, Math.max(0, v))) as Vec3);
      const c = Math.max(Math.abs(lab[1]), Math.abs(lab[2]));
      if (s === 0) mid = Math.max(mid, c);
      if (c > m) { m = c; at = `${s > 0 ? "+" : ""}${s} stops: a* ${lab[1].toFixed(1)}, b* ${lab[2].toFixed(1)}`; }
    }
    if (m >= 3) tints.push({ name, m, at });
  }
  tints.sort((a, b) => b.m - a.m);
  return { mid, tints: tints.map(t => `${t.name} (strongest at ${t.at})`) };
}

const fileSafe = (s: string) => s.replace(/ · /g, " - ").replace(/−/g, "-").replace(/[\/\\:*?"<>|]/g, "-");
const write = (file: string, text: string) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, text); };

function zip(dir: string, zipName: string, entries: string[]) {
  if (!ZIP) return;
  const z = path.join(dir, zipName);
  fs.rmSync(z, { force: true });
  execFileSync("zip", ["-r", "-q", "-X", "-9", z, ...entries], { cwd: dir, stdio: "inherit" });
  console.log(`zip  ${z}  ${(fs.statSync(z).size / 1e6).toFixed(1)} MB`);
}

// ------------------------------------------------------------------ Resolve and DJI packs

/** The film looks in the Resolve and DJI packs: Kinora's film stocks as they come. */
const RESOLVE_LOOKS = ["kinora-k1", "film-250d", "film-500t", "film-200t", "film-50d", "film-5277", "film-e500", "film-5293", "film-5247", "film-p400", "film-e100", "film-r100f", "film-m250"];

async function resolvePacks() {
  const base = path.join(OUT, "Kinora-Resolve-Pack");
  fs.rmSync(base, { recursive: true, force: true });
  const DJI = "DJI Action 5 Pro - after DJI D-Log M LUT, or Normal mode (Rec.709)";
  const folders: { folder: string; inp: Input; tag: string }[] = [
    { folder: "Blackmagic Film Gen5 (Pocket 4K-6K, BRAW)", inp: { space: space("bmd-film-gen5") }, tag: shortName(space("bmd-film-gen5")) },
    { folder: "DaVinci Wide Gamut Intermediate (any camera)", inp: { space: space("davinci-intermediate") }, tag: shortName(space("davinci-intermediate")) },
    { folder: "Sony S-Log3 SGamut3.Cine", inp: { space: space("slog3") }, tag: shortName(space("slog3")) },
    { folder: "ARRI LogC3 AWG3", inp: { space: space("logc3") }, tag: shortName(space("logc3")) },
    { folder: DJI, inp: { space: space("rec709-camera") }, tag: shortName(space("rec709-camera")) },
    { folder: "DWG Color Managed", inp: { space: space("davinci-intermediate"), output: "dwg" }, tag: "DWG Color Managed" },
    { folder: "DWG Color Managed - DJI D-Log M after DJI LUT", inp: { space: space("rec709-camera"), output: "dwg" }, tag: "DJI after DJI LUT, DWG Color Managed" },
  ];
  const st = newStat(), dji = newStat();
  const grey = greyCheck(RESOLVE_LOOKS.map(id => ({ name: lookById(id).name, p: paramsFor(id) })));
  const looks: LookLine[] = [];
  for (const id of RESOLVE_LOOKS) {
    const L = lookById(id), p = paramsFor(id);
    looks.push({ name: L.name, note: L.note });
    for (const f of folders) {
      const text = await bakeText(p, L.name, f.inp, 65);
      write(path.join(base, f.folder, `Kinora ${L.name} (${f.tag}).cube`), text);
      checkCube(text, p, f.inp, st);
      if (f.inp.space?.id === "rec709-camera") checkCube(text, p, f.inp, dji);
    }
    console.log("resolve", L.name);
  }
  const all = summarise(st, grey), dj = summarise(dji, grey);
  dj.dwgCode = all.dwgCode;
  write(path.join(base, "READ ME FIRST - DaVinci Resolve setup.txt"), resolveReadme(looks, all, DATE));
  write(path.join(base, DJI, "READ ME - DJI Osmo Action 5 Pro.txt"), djiReadme(looks, dj, DATE));
  console.log(`resolve checks: mean ${all.meanDe.toFixed(3)} dE00, p99 ${all.p99De.toFixed(3)}, max ${all.maxDe.toFixed(3)}, mid grey |a*,b*| ${grey.mid.toFixed(2)}, DWG round trip ${all.dwgCode.toFixed(5)}`);
  for (const t of grey.tints) console.log("  tints greys:", t);
  const P = "Kinora-Resolve-Pack/";
  zip(OUT, "Kinora-Resolve-Pack.zip", [P + "READ ME FIRST - DaVinci Resolve setup.txt", ...folders.slice(0, 4).map(f => P + f.folder), P + "DWG Color Managed"]);
  zip(OUT, "Kinora-DJI-Action5-Pack.zip", [P + DJI, P + "DWG Color Managed", P + "DWG Color Managed - DJI D-Log M after DJI LUT"]);
  if (CLEAN && ZIP) fs.rmSync(base, { recursive: true, force: true });
}

// ------------------------------------------------------------------ Cine Print pack

/** Contact-sheet pictures: licensed media already in the repo. */
const DEFAULT_SHEET_IMAGES = [
  { file: "client/public/media/landing/src-bridge-2048.webp", label: "Day exterior" },
  { file: "client/public/media/landing/src-closeup-2048.webp", label: "Skin" },
  { file: "client/public/media/landing/src-lamp-2048.webp", label: "Lamplight interior" },
  { file: "client/public/media/landing/raw-tallinn-before-2048.webp", label: "Landscape (RAW)" },
];
const DEFAULT_SHEET_CREDITS = "Pictures: three frames from \"Tears of Steel\", (CC) Blender Foundation, mango.blender.org, CC BY 3.0; Tallinn old town, a Hasselblad L1D-20c DNG from raw.pixls.us released CC0 (public domain), developed neutrally in Kinora. Only resized and cropped before the looks were applied.";

const sheetDir = opt("--sheet");
const sheetSpec: { images: { file: string; label: string }[]; credits: string } | null = sheetDir ? JSON.parse(fs.readFileSync(path.join(sheetDir, "sheet.json"), "utf8")) : null;
const SHEET_IMAGES = sheetSpec ? sheetSpec.images.map(i => ({ file: path.resolve(sheetDir!, i.file), label: i.label })) : DEFAULT_SHEET_IMAGES;
const SHEET_CREDITS = sheetSpec ? sheetSpec.credits : DEFAULT_SHEET_CREDITS;

const CINE_INPUTS: (CineInput & { inp: Input; tag: string })[] = [
  { folder: "Rec.709 video (phones, DJI Normal, any editor)", tag: "Rec.709 video", inp: { space: null },
    what: "Normal video and photos: iPhone/Android video, DJI Normal mode, any Rec.709 clip. Same as Kinora's Develop > Export > Cube LUT.",
    where: "Any app: Resolve (Simple project), Premiere, Final Cut, CapCut, LumaFusion, OBS." },
  { folder: "Apple Log (iPhone)", tag: "Apple Log", inp: { space: space("applelog") },
    what: "iPhone 15 Pro and later shot in Apple Log. Apple Log in, Rec.709 Gamma 2.4 out.",
    where: "Resolve Simple project, Final Cut Pro, Premiere Pro." },
  { folder: "DJI D-Log M - after DJI's LUT", tag: "DJI after DJI LUT", inp: { space: space("rec709-camera") },
    what: "DJI D-Log M after DJI's own D-Log M to Rec.709 LUT (put DJI's LUT on the node before). Also fine on DJI Normal-mode footage.",
    where: "Resolve Simple project (the same route as the Kinora DJI pack)." },
  { folder: "DaVinci Wide Gamut Intermediate - Simple project", tag: "DaVinci Wide Gamut", inp: { space: space("davinci-intermediate") },
    what: "Any camera after a Color Space Transform to DaVinci Wide Gamut / DaVinci Intermediate. Rec.709 Gamma 2.4 out.",
    where: "Resolve, DaVinci YRGB (Simple) project." },
  { folder: "DWG Color Managed", tag: "DWG Color Managed", inp: { space: space("davinci-intermediate"), output: "dwg" },
    what: "DaVinci WG/Intermediate in and out: Resolve converts each camera on the way in and to Rec.709 on the way out.",
    where: "Resolve, DaVinci YRGB Color Managed project, DWG timeline, Output DRT None." },
];
const SIZES = [{ n: 65, folder: "65-point (grading)" }, { n: 33, folder: "33-point (monitoring)" }];

/** Pack name: the Cine Print family's names carry their code; the styles get one. */
const packName = (code: string, id: string) => { const n = lookById(id).name; return n.startsWith(code) ? n : `${code} ${n}`; };

async function loadRgb(file: string, w: number, h: number) {
  const { data } = await sharp(file).resize(w, h, { fit: "cover", position: "centre" }).removeAlpha().toColourspace("srgb").raw().toBuffer({ resolveWithObject: true });
  return data;
}
/** Run 8-bit RGB through a look's 33-point Rec.709 LUT (what the LUT itself does). */
function applyLook(src: Buffer, lut: Lut3D): Buffer {
  const out = Buffer.alloc(src.length), memo = new Map<number, Vec3>();
  for (let i = 0; i < src.length; i += 3) {
    const k = (src[i] << 16) | (src[i + 1] << 8) | src[i + 2];
    let v = memo.get(k);
    if (!v) { v = applyLut(lut, [src[i] / 255, src[i + 1] / 255, src[i + 2] / 255]) as Vec3; memo.set(k, v); }
    out[i] = Math.round(Math.min(1, Math.max(0, v[0])) * 255); out[i + 1] = Math.round(Math.min(1, Math.max(0, v[1])) * 255); out[i + 2] = Math.round(Math.min(1, Math.max(0, v[2])) * 255);
  }
  return out;
}
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

async function contactSheet(rows: { name: string; lut: Lut3D }[], file: string) {
  const TW = 400, TH = 168, LW = 380, GAP = 6, RH = TH + GAP, HEAD = 120, FOOT = 70;
  const W = LW + SHEET_IMAGES.length * (TW + GAP) + GAP;
  const srcs = await Promise.all(SHEET_IMAGES.map(s => loadRgb(path.resolve(ROOT, s.file), TW, TH)));
  const comp: sharp.OverlayOptions[] = [];
  const all = [{ name: "Original (no LUT)", lut: null as Lut3D | null }, ...rows];
  const H = HEAD + all.length * RH + FOOT;
  comp.push({ input: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${HEAD}">
    <text x="${GAP + 4}" y="48" font-family="DejaVu Sans, sans-serif" font-size="32" font-weight="bold" fill="#f2efe8">Kinora Cine Print</text>
    <text x="${GAP + 4}" y="82" font-family="DejaVu Sans, sans-serif" font-size="17" fill="#b9b4aa">${rows.length} negative x print x process looks, colour only (as the LUTs apply it). Baked ${DATE}.</text>
    ${SHEET_IMAGES.map((s, i) => `<text x="${LW + GAP + i * (TW + GAP)}" y="${HEAD - 12}" font-family="DejaVu Sans, sans-serif" font-size="15" fill="#8d887f">${esc(s.label)}</text>`).join("")}
  </svg>`), top: 0, left: 0 });
  for (let r = 0; r < all.length; r++) {
    const y = HEAD + r * RH, row = all[r];
    const m = row.name.match(/^(CP-\d\d) (.*)$/);
    const parts = m ? m[2].split(" · ") : [row.name];
    const lines = parts.length > 1 ? parts : [parts[0]];
    comp.push({ input: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${LW}" height="${TH}">
      ${m ? `<text x="${GAP + 4}" y="40" font-family="DejaVu Sans Mono, monospace" font-size="22" font-weight="bold" fill="#e8b25c">${m[1]}</text>` : ""}
      ${lines.map((l, i) => `<text x="${GAP + 4}" y="${(m ? 72 : 50) + i * 26}" font-family="DejaVu Sans, sans-serif" font-size="${i ? 17 : 19}" fill="${i ? "#c9c4ba" : "#f2efe8"}">${esc(l)}</text>`).join("")}
    </svg>`), top: y, left: 0 });
    for (let i = 0; i < srcs.length; i++) {
      const px = row.lut ? applyLook(srcs[i], row.lut) : srcs[i];
      comp.push({ input: await sharp(px, { raw: { width: TW, height: TH, channels: 3 } }).png().toBuffer(), top: y, left: LW + GAP + i * (TW + GAP) });
    }
  }
  const credit = SHEET_CREDITS.match(/.{1,190}(\s|$)/g)!.map(s => s.trim());
  comp.push({ input: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${FOOT}">
    ${credit.map((l, i) => `<text x="${GAP + 4}" y="${24 + i * 20}" font-family="DejaVu Sans, sans-serif" font-size="14" fill="#8d887f">${esc(l)}</text>`).join("")}
  </svg>`), top: H - FOOT, left: 0 });
  await sharp({ create: { width: W, height: H, channels: 3, background: "#16140f" } }).composite(comp).jpeg({ quality: 88, mozjpeg: true }).toFile(file);
  console.log("sheet", file);
}

/** Pairwise mean dE00 between looks over a set of photos (the same method as the style-library checks). */
async function distinctness(ids: string[], names: string[]) {
  const dir = opt("--testset");
  let files: { file: string; gain?: number }[];
  if (dir) {
    const meta = fs.existsSync(path.join(dir, "meta.json")) ? JSON.parse(fs.readFileSync(path.join(dir, "meta.json"), "utf8")) : {};
    files = fs.readdirSync(dir).filter(f => /\.(png|jpe?g|webp|tiff?)$/i.test(f)).sort().map(f => ({ file: path.join(dir, f), gain: meta[f.replace(/\.[^.]+$/, "")]?.gain }));
  } else files = SHEET_IMAGES.map(s => ({ file: path.resolve(ROOT, s.file) }));
  const imgs = await Promise.all(files.map(async f => ({ ...f, d: (await sharp(f.file).resize({ height: 160 }).removeAlpha().toColourspace("srgb").raw().toBuffer()) })));
  const labs: Vec3[][] = [];
  for (const id of ids) {
    const p = paramsFor(id); bakeLut(p, null, 9);
    const lab: Vec3[] = [];
    for (const im of imgs) {
      p.sourceGain = im.gain;
      const memo = new Map<number, Vec3>();
      for (let i = 0; i < im.d.length; i += 3) {
        if ((i / 3) % 7) continue;
        const k = (im.d[i] << 16) | (im.d[i + 1] << 8) | im.d[i + 2];
        let v = memo.get(k);
        if (!v) { v = srgbToLab(transform([im.d[i] / 255, im.d[i + 1] / 255, im.d[i + 2] / 255], p, null).map(x => Math.min(1, Math.max(0, x))) as Vec3); memo.set(k, v); }
        lab.push(v);
      }
    }
    labs.push(lab);
  }
  const L = (a: Vec3) => ({ l: a[0], a: a[1], b: a[2] });
  const n = ids.length, D = ids.map(() => ids.map(() => 0));
  for (let a = 0; a < n; a++) for (let b = a + 1; b < n; b++) {
    let s = 0; for (let k = 0; k < labs[a].length; k += 2) s += deltaE2000(L(labs[a][k]), L(labs[b][k]));
    D[a][b] = D[b][a] = s / Math.ceil(labs[a].length / 2);
  }
  const pairs: { d: number; a: number; b: number }[] = [];
  for (let a = 0; a < n; a++) for (let b = a + 1; b < n; b++) pairs.push({ d: D[a][b], a, b });
  pairs.sort((x, y) => x.d - y.d);
  const lines = [`Pairwise mean dE00 over ${imgs.length} photos (${dir ? "test set" : "contact-sheet photos"}), ${pairs.length} pairs`,
    `min ${pairs[0].d.toFixed(2)}  median ${pairs[pairs.length >> 1].d.toFixed(2)}  max ${pairs[pairs.length - 1].d.toFixed(2)}  pairs under 4: ${pairs.filter(p => p.d < 4).length}`, "",
    "Nearest neighbour of each look:"];
  for (let a = 0; a < n; a++) { let j = -1; for (let b = 0; b < n; b++) if (b !== a && (j < 0 || D[a][b] < D[a][j])) j = b; lines.push(`  ${D[a][j].toFixed(2).padStart(5)}  ${names[a]}  ~  ${names[j]}`); }
  lines.push("", "Closest ten pairs:", ...pairs.slice(0, 10).map(p => `  ${p.d.toFixed(2).padStart(5)}  ${names[p.a]}  ~  ${names[p.b]}`));
  return { min: pairs[0].d, minPair: `${names[pairs[0].a]} and ${names[pairs[0].b]}`, median: pairs[pairs.length >> 1].d, images: imgs.length, report: lines.join("\n"), under4: pairs.filter(p => p.d < 4).length };
}

async function cinePrintPack() {
  const NAME = "Kinora-Cine-Print-Pack";
  const base = path.join(OUT, NAME);
  fs.rmSync(base, { recursive: true, force: true });
  const looks = CINE_PRINT_PACK.map(e => ({ ...e, name: packName(e.code, e.id), look: lookById(e.id) }));
  const dist = await distinctness(looks.map(l => l.id), looks.map(l => l.name));
  console.log(dist.report);
  if (dist.under4) console.warn(`WARNING: ${dist.under4} pairs of looks are under 4 dE00 apart`);
  const st65 = newStat(), st33 = newStat();
  const sheetLuts: { name: string; lut: Lut3D }[] = [];
  for (const l of looks) {
    const p = paramsFor(l.id);
    for (const s of SIZES) for (const i of CINE_INPUTS) {
      const text = await bakeText(p, fileSafe(l.name), i.inp, s.n);
      write(path.join(base, s.folder, i.folder, `${fileSafe(l.name)} (${i.tag}).cube`), text);
      checkCube(text, p, i.inp, s.n === 65 ? st65 : st33);
      if (s.n === 33 && !i.inp.space) sheetLuts.push({ name: l.name, lut: readCube(text).lut });
    }
    console.log("cineprint", l.name);
  }
  const checks = summarise(st65, null), c33 = summarise(st33, null);
  for (const [n, c] of [[65, checks], [33, c33]] as const) console.log(`cineprint ${n}: mean ${c.meanDe.toFixed(3)} dE00, p99 ${c.p99De.toFixed(3)}, max ${c.maxDe.toFixed(3)}, DWG round trip ${c.dwgCode.toFixed(5)}`);
  await contactSheet(sheetLuts, path.join(base, "Kinora Cine Print - contact sheet.jpg"));
  fs.copyFileSync(path.join(base, "Kinora Cine Print - contact sheet.jpg"), path.join(OUT, "Kinora Cine Print - contact sheet.jpg"));
  const lines: (LookLine & { texture?: boolean })[] = looks.map(l => ({ name: l.name, note: l.look.note, texture: l.look.family !== "Cine Print" }));
  write(path.join(base, "READ ME FIRST - Kinora Cine Print.txt"), cinePrintReadme(lines, CINE_INPUTS, checks, c33, dist, DATE, SHEET_CREDITS));
  write(path.join(base, "Distinctness (dE00).txt"), dist.report + "\n");
  write(path.join(base, "CREDITS.txt"), `Contact sheet: ${SHEET_CREDITS}\nFilm data adapted from spectral_film_lut (J. Lohse, MIT).\nLook names are Kinora's own.\n`);
  zip(OUT, `${NAME}.zip`, [NAME]);
  if (SPLIT) {
    // One zip per input, each with the READ ME, credits and contact sheet. File names come from the shop catalogue.
    const files = ONE_TIME.pack_cineprint.files.filter(f => f.id !== "all");
    if (files.length !== CINE_INPUTS.length) throw new Error("shared/tiers.ts Cine Print files don't match CINE_INPUTS");
    const common = ["READ ME FIRST - Kinora Cine Print.txt", "CREDITS.txt", "Distinctness (dE00).txt", "Kinora Cine Print - contact sheet.jpg"].map(f => `${NAME}/${f}`);
    CINE_INPUTS.forEach((inp, i) => zip(OUT, files[i].file, [...common, ...SIZES.map(sz => `${NAME}/${sz.folder}/${inp.folder}`)]));
  }
  if (CLEAN && ZIP) fs.rmSync(base, { recursive: true, force: true });
}

// ------------------------------------------------------------------ main

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const t = Date.now();
  if (WHAT === "resolve" || WHAT === "all") await resolvePacks();
  if (WHAT === "cineprint" || WHAT === "all") await cinePrintPack();
  if (!["resolve", "cineprint", "all"].includes(WHAT)) throw new Error(`unknown pack "${WHAT}" (resolve, cineprint or all)`);
  console.log(`done in ${((Date.now() - t) / 1000).toFixed(0)} s -> ${OUT}`);
})().catch(e => { console.error(e); process.exit(1); });
