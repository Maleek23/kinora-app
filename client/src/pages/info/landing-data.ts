/**
 * Content for the public landing page. Every picture under /media/landing is
 * a real Kinora render made by scripts/landing/render-media.mjs (same look
 * LUT and WebGL texture pass as Develop); the live darkroom runs that engine
 * in the page. Sources: "Tears of Steel" 4K masters (CC BY 3.0, Blender
 * Foundation), CC0 RAW files from raw.pixls.us and CC0 / public-domain / CC BY
 * photos from Wikimedia Commons (credited on the page).
 *
 * Counts are checked against the engine by scripts/landing/check-counts.ts.
 */

export const TOS_CREDIT = "Tears of Steel, (CC) Blender Foundation, mango.blender.org, CC BY 3.0";
export const TOS_URL = "https://mango.blender.org/";
export const RAWPIXLS_URL = "https://raw.pixls.us/";

/** Library size (styles in pipeline.ts / styles.ts, film looks in FILM_LOOKS). */
export const COUNTS = { styles: 95, families: 9, filmStocks: 37, negatives: 28, prints: 5, cameraInputs: 14 } as const;

/** Frames the live darkroom develops (Tears of Steel 4K master; the code is the frame number). */
export interface LiveFrame { id: string; label: string; code: string; alt: string; focus: number; neg: string; print: string }
export const LIVE_FRAMES: LiveFrame[] = [
  { id: "lamp", label: "Lamplight", code: "8785", alt: "A woman in a lamp-lit room full of books, looking up", focus: 0.6, neg: "kodak5219", print: "kodak2383" },
  { id: "canal", label: "Street", code: "6769", alt: "A man in a printed jacket walking past canal houses and a red car", focus: 0.35, neg: "kodakPortra400", print: "scan" },
  { id: "closeup", label: "Close-up", code: "9937", alt: "Close-up of a worried woman's face against blurred green trees", focus: 0.72, neg: "kodakPortra400", print: "kodakEndura" },
  { id: "trio", label: "Lamps", code: "4753", alt: "Three people in a cluttered room lit by table lamps", focus: 0.55, neg: "kodak5219", print: "kodak2383" },
  { id: "bridge", label: "Bridge", code: "0721", alt: "Two people leaning on the railing of a canal bridge under spring trees", focus: 0.4, neg: "kodak5207", print: "fuji3513di" },
];

/** RAW in, film out: CC0 DNGs from raw.pixls.us, decoded by Kinora's own DNG reader. */
export interface RawFrame { id: string; label: string; camera: string; alt: string; look: string; lookName: string; note: string }
export const RAW_FRAMES: RawFrame[] = [
  { id: "tallinn", label: "Old town", camera: "Hasselblad L1D-20c", alt: "Tallinn's old town from above: red roofs, a church spire and the sea", look: "kinora-k1", lookName: "K-1 Kinora Print", note: "Day cine negative on a projection print, timed a little warm." },
  { id: "dunes", label: "Dunes", camera: "Ricoh GR III", alt: "A sandy path through dune grass toward the sea under evening clouds", look: "film-p400", lookName: "P-400 Portrait", note: "Portrait negative, lab scanned. Soft contrast, warm grass." },
  { id: "cellar", label: "Cellar", camera: "Samsung Galaxy S23", alt: "Oak barrels stacked on wooden racks in a cellar, one stencilled BRANDY", look: "film-m250", lookName: "M-250 Cine Mono", note: "B&W cine negative on B&W print film: the wood grain and the stencils carry it." },
  { id: "drone", label: "Drone", camera: "DJI FC4382", alt: "A hilltop castle above a forested valley, seen from a drone late in the day", look: "style-golden-hour", lookName: "Golden Hour", note: "Late-sun grade on a drone DNG: warm highlights, deep green shade, the sky kept soft." },
];

/** Shoot's look dial (ids in pipeline.ts LOOKS; names checked by check-counts.ts). */
export const DIAL: { id: string; name: string; code: string; note: string }[] = [
  { id: "kinora-k1", name: "K-1 Kinora Print", code: "K-1", note: "The house look: cine negative, projection print." },
  { id: "film-500t", name: "N-500T Night Cine", code: "500T", note: "Fast tungsten stock for lamps and streetlight." },
  { id: "film-p400", name: "P-400 Portrait", code: "P-400", note: "Soft portrait negative, lab scanned." },
  { id: "film-v50", name: "V-50 Saturated Slide", code: "V-50", note: "Slide film: deep colour, little latitude." },
  { id: "film-inst", name: "I-1000 Instant", code: "I-1K", note: "Instant film: soft, creamy, a little faded." },
  { id: "film-m250", name: "M-250 Cine Mono", code: "M-250", note: "B&W cine negative on B&W print film." },
];

/** Thumbnails in the library strip: real renders, one or more per family. */
export const LIBRARY: { id: string; name: string; family: string }[] = [
  { id: "style-teal-orange", name: "Teal & Orange", family: "Cinema" },
  { id: "style-golden-hour", name: "Golden Hour", family: "Light & time" },
  { id: "style-lith", name: "Lith Print", family: "Art & print" },
  { id: "film-inst", name: "I-1000 Instant", family: "Film stock" },
  { id: "film-m400", name: "M-400 Grit", family: "Film stock" },
  { id: "film-250d", name: "N-250D Day Cine", family: "Film stock" },
  { id: "style-day-night", name: "Day for Night", family: "Cinema" },
  { id: "style-editorial", name: "Editorial", family: "Photo genres" },
  { id: "style-vhs", name: "VHS Tape", family: "Digital eras" },
  { id: "style-sodium", name: "Sodium Street", family: "Light & time" },
  { id: "style-airy-japanese", name: "Airy Japanese", family: "Regional" },
  { id: "style-pastel", name: "Pastel High-Key", family: "Creator" },
  { id: "film-p160", name: "P-160 Natural", family: "Film stock" },
  { id: "style-ccd", name: "CCD Compact", family: "Digital eras" },
  { id: "style-expired", name: "Expired Stock", family: "Film" },
  { id: "style-cyanotype", name: "Cyanotype", family: "Art & print" },
  { id: "film-e100", name: "E-100 Vivid", family: "Film stock" },
  { id: "film-k64", name: "K-64 Vintage Slide", family: "Film stock" },
];

export const FAMILIES: [string, number][] = [
  ["Film", 11], ["Cinema", 17], ["Cine Print", 19], ["Digital eras", 9], ["Photo genres", 8],
  ["Creator", 6], ["Regional", 6], ["Light & time", 9], ["Art & print", 10],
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
  ["Photo · video", "Graded, with grain, halation and crop baked in"],
];

/** From docs/VALIDATION.md, the round-trip self-test. */
export const ROUND_TRIP: { case: string; mean: string; max: string; pass: boolean }[] = [
  { case: "16-bit TIFF, letterboxed", mean: "0.01", max: "0.03", pass: true },
  { case: "H.264 video, CapCut-style", mean: "0.62", max: "1.79", pass: true },
  { case: "Display P3 JPEG, iPhone-style", mean: "0.67", max: "2.87", pass: true },
  { case: "Shown at gamma 2.2, not 2.4", mean: "2.11", max: "3.13", pass: false },
  { case: "No LUT applied", mean: "9.62", max: "", pass: false },
];
