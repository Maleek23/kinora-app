/**
 * Content for the public landing page. Every image under /media/landing is a
 * real Kinora render made by scripts/landing/render-media.mjs (same look LUT
 * and WebGL texture pass as Develop), from "Tears of Steel" frames
 * (CC BY 3.0, Blender Foundation, mango.blender.org).
 *
 * Counts are checked against the engine by scripts/landing/check-counts.ts.
 */

export const media = (name: string) => `/media/landing/${name}.webp`;

export const TOS_CREDIT = "Tears of Steel, (CC) Blender Foundation, mango.blender.org, CC BY 3.0";
export const TOS_URL = "https://mango.blender.org/";

/** Library size (styles in pipeline.ts / styles.ts, film looks in FILM_LOOKS). */
export const COUNTS = { styles: 73, families: 8, filmStocks: 37, negatives: 28, prints: 5, cameraInputs: 14 } as const;

export interface Photo { id: string; label: string; alt: string; focus: number }
export const PHOTOS: Photo[] = [
  { id: "lamp", label: "Lamplight", alt: "A woman in a lamp-lit room full of books, looking up", focus: 0.6 },
  { id: "bridge", label: "Canal bridge", alt: "Two people leaning on the railing of a canal bridge under spring trees", focus: 0.5 },
  { id: "closeup", label: "Close-up", alt: "Close-up of a woman's worried face against blurred green trees", focus: 0.72 },
  { id: "canal", label: "Street", alt: "A man in a printed jacket walking past canal houses and a red car", focus: 0.4 },
];

export interface LookOption { id: string; name: string; kind: string; note: string }
export const COMPARE_LOOKS: LookOption[] = [
  { id: "kinora-k1", name: "K-1 Kinora Print", kind: "House look", note: "Daylight cine negative on a projection print, timed a little warm." },
  { id: "film-500t", name: "N-500T Night Cine", kind: "Cinema stock", note: "Fast tungsten negative, printed. Made for lamps and streetlight." },
  { id: "film-p400", name: "P-400 Portrait", kind: "Photo stock", note: "Portrait negative, lab scanned. Soft contrast, kind to skin." },
  { id: "film-v50", name: "V-50 Saturated Slide", kind: "Slide film", note: "Reversal film viewed directly: deep colour, little latitude." },
  { id: "film-m250", name: "M-250 Cine Mono", kind: "Black & white", note: "B&W cine negative on B&W print film." },
  { id: "style-bleach", name: "Bleach Bypass", kind: "Style", note: "Silver left in the print: dense blacks, quiet colour." },
];

export const PL_NEGATIVES = [
  { id: "kodak5207", name: "N-250D Day Cine" },
  { id: "kodak5219", name: "N-500T Night Cine" },
  { id: "kodakPortra400", name: "P-400 Portrait" },
];
export const PL_PRINTS = [
  { id: "kodak2383", name: "Standard projection print" },
  { id: "fuji3513di", name: "Soft projection print" },
  { id: "scan", name: "Lab scan" },
];

export interface TextureFx { id: string; name: string; body: string; alt: string; ratio: string; where: string; focus: number }
export const TEXTURE_FX: TextureFx[] = [
  {
    id: "grain", focus: 0.4, name: "Grain", ratio: "1000 / 417", where: "Texture",
    body: "Added in density, per dye layer, sized for the gauge. Shadows carry coarser grain than highlights, as on a negative.",
    alt: "Close-up of a face, without and with 16mm grain",
  },
  {
    id: "halation", focus: 0.2, name: "Halation", ratio: "1440 / 600", where: "Texture",
    body: "Bright light passes through the emulsion, bounces off the film base and comes back red. It shows as a warm rim where lamps meet darker surroundings.",
    alt: "A room with table lamps, without and with halation around the lamps",
  },
  {
    id: "burn", focus: 0.9, name: "Edge burn", ratio: "1440 / 600", where: "Texture · Light leak",
    body: "Light reaching the roll from one edge: ragged red fingers that run through orange into a creamy, burnt-out edge.",
    alt: "Two people on a bridge, without and with an edge burn on the right",
  },
  {
    id: "skin", focus: 0.72, name: "Skin protect", ratio: "1440 / 600", where: "Grade · Skin",
    body: "A strong cross-process look on the left. With Protect, faces keep their own colour inside a skin mask while everything else stays styled.",
    alt: "A face through a cross-process look, without and with skin protect",
  },
];

/** Thumbnails in the library strip: real renders, one or more per family. */
export const LIBRARY: { id: string; name: string; family: string }[] = [
  { id: "style-teal-orange", name: "Teal & Orange", family: "Cinema" },
  { id: "film-250d", name: "N-250D Day Cine", family: "Film stock" },
  { id: "style-golden-hour", name: "Golden Hour", family: "Light & time" },
  { id: "style-lith", name: "Lith Print", family: "Art & print" },
  { id: "style-ccd", name: "CCD Compact", family: "Digital eras" },
  { id: "film-inst", name: "I-1000 Instant", family: "Film stock" },
  { id: "style-editorial", name: "Editorial", family: "Photo genres" },
  { id: "style-day-night", name: "Day for Night", family: "Cinema" },
  { id: "style-airy-japanese", name: "Airy Japanese", family: "Regional" },
  { id: "film-m400", name: "M-400 Grit", family: "Film stock" },
  { id: "style-pastel", name: "Pastel High-Key", family: "Creator" },
  { id: "style-expired", name: "Expired Stock", family: "Film" },
  { id: "film-k64", name: "K-64 Vintage Slide", family: "Film stock" },
  { id: "style-sodium", name: "Sodium Street", family: "Light & time" },
  { id: "style-vhs", name: "VHS Tape", family: "Digital eras" },
  { id: "film-e100", name: "E-100 Vivid", family: "Film stock" },
  { id: "style-cyanotype", name: "Cyanotype", family: "Art & print" },
  { id: "film-p160", name: "P-160 Natural", family: "Film stock" },
];

export const FAMILIES: [string, number][] = [
  ["Film", 11], ["Cinema", 16], ["Digital eras", 9], ["Photo genres", 8],
  ["Creator", 5], ["Regional", 6], ["Light & time", 8], ["Art & print", 10],
];

/** Camera log inputs (logspaces.ts), grouped by maker as people look for them. */
export const CAMERAS: [string, string][] = [
  ["iPhone", "Apple Log"],
  ["DJI", "D-Log M, via DJI's Rec.709 LUT"],
  ["Blackmagic", "Film Gen 5 · DaVinci Intermediate"],
  ["Sony", "S-Log3 / S-Gamut3.Cine"],
  ["ARRI", "LogC3 · LogC4"],
  ["RED", "Log3G10 / RWG"],
  ["Canon", "C-Log2 · C-Log3 / Cinema Gamut"],
  ["Fujifilm", "F-Log · F-Log2"],
  ["Nikon", "N-Log"],
  ["Panasonic", "V-Log / V-Gamut"],
];

export const EXPORTS: [string, string][] = [
  [".cube 33³", "Premiere, Final Cut, CapCut, LumaFusion, Photoshop, OBS"],
  [".cube 65³", "Resolve finishing, and the camera-log LUTs"],
  ["Resolve node kit", "Log LUTs plus a node tree for the free version of Resolve"],
  [".3dl · HALD", "Nuke, Baselight, darktable, GIMP"],
  ["Photo · video", "Graded with grain, halation and crop baked in"],
];

/** From docs/VALIDATION.md, the round-trip self-test. */
export const ROUND_TRIP: { case: string; mean: string; max: string; pass: boolean }[] = [
  { case: "16-bit TIFF, letterboxed", mean: "0.01", max: "0.03", pass: true },
  { case: "H.264 video, CapCut-style", mean: "0.62", max: "1.79", pass: true },
  { case: "Display P3 JPEG, iPhone-style", mean: "0.67", max: "2.87", pass: true },
  { case: "Shown at gamma 2.2, not 2.4", mean: "2.11", max: "3.13", pass: false },
  { case: "No LUT applied", mean: "9.62", max: "", pass: false },
];
