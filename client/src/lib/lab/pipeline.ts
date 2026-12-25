/**
 * Kinora Lab pipeline
 *
 * Everything that changes color is baked into one 3D LUT on the CPU, so the
 * same transform drives the live preview (GPU), the exported .cube/.3dl/HALD
 * files and every editing app that loads them. Texture (grain, halation) and
 * crop are spatial, so they live in the shader and photo export only.
 */

import { DEFAULT_SCENE_K, applyMatrix, filmBalanceMatrix, stockBalanceK } from "./filmbalance";
import { fitToGamut } from "./logspaces";
import { gradePre, gradePost, type Grade } from "./grade";
import { skinLine, skinSettings } from "./skincore";
import { STYLE_RECIPES, type Season, type StyleFamily } from "./styles";
import { bakeFilmLut, sampleFilmLut, simulateFilm, peekFilmLut, resolveChain, FILM_STOCKS, PRINT_LAB_NEGATIVES, COLOR_PRINTS, BW_PRINT, isBwFilm, type FilmStockId, type FilmOptions } from "./filmsim/sim";

export type Vec3 = [number, number, number];

export interface LabParams {
  exposure: number;    // stops, -2..2
  contrast: number;    // -1..1
  highlights: number;  // -1..1
  shadows: number;     // -1..1
  temperature: number; // -1..1 (cool..warm)
  tint: number;        // -1..1 (green..magenta)
  saturation: number;  // -1..1
  look: string;        // id from LOOKS, or "custom"
  lookStrength: number; // 0..1
  boldness?: number;   // 0..2: how far each stock departs from neutral (1 = as designed)
  unbake?: number;     // 0..1: undo the contrast/saturation a phone bakes into JPEG/HEIC
  /** Hidden: linear gain restoring a source stored with highlight headroom (RAW/DNG). Never part of a look. */
  sourceGain?: number;
  /** 0..1 per photo: ease the colour cast and fix clear exposure mistakes before the look (see autobalance.ts). */
  autoBalance?: number;
  /** Hidden: this photo's measured auto balance as linear RGB multipliers, at the chosen strength. Never part of a look. */
  autoGain?: [number, number, number];
  /** 0..1: film white balance, 0 = neutral (camera-balanced), 1 = as shot on the stock's own balance. Film looks only. */
  filmBalance?: number;
  /** Hidden: colour temperature (K) of the light the photo was balanced for (metadata or estimate). Never part of a look. */
  sceneKelvin?: number;
  /** Hidden: the source pixels are Display P3 (decoded without the browser's clip to sRGB). Never part of a look. */
  sourceGamut?: "p3";
  grain: number;       // 0..1
  grainSize: number;   // 0.5..3
  halation: number;    // 0..1
  halationRadius: number; // 0.2..1
  vignette?: number;   // 0..1 corner darkening (photo/video only, not in LUTs)
  softness?: number;   // 0..1 gentle blur that softens phone sharpening (photo/video only)
  /** Film gauge the grain and resolution are sized for (frame-relative). Default 35mm. */
  gauge?: "8" | "16" | "35" | "65";
  bloom?: number;       // 0..1 veiling glare: very wide, neutral, low gain
  irradiation?: number; // 0..1 light spreading inside the emulsion: tiny, neutral
  acutance?: number;    // 0..1 edge contrast development leaves at boundaries
  aberration?: number;  // 0..1 lateral chromatic aberration (red/blue fringes toward the corners)
  chromaBleed?: number; // 0..1 video tape: colour smeared sideways past the edges it belongs to
  weave?: number;       // 0..1 gate weave: slow sub-pixel frame jitter (video only)
  fog?: number;         // 0..1 base fog: lifted, warm-tinted blacks
  leak?: number;        // 0..1 light leak: soft warm glow from one edge, or an edge burn (leakType)
  /** Light leak kind: a soft glow, or an end-of-roll edge burn (ragged red → orange → yellow → white from one edge). */
  leakType?: "glow" | "burn" | "lip";
  /** Edge the leak comes in from. Unset: the glow picks an edge per shot. */
  leakEdge?: "bottom" | "top" | "left" | "right";
  leakSize?: number;     // 0..1 how far the burn reaches into the frame
  leakPos?: number;      // 0..1 where along the edge it reaches furthest
  leakDrift?: number;    // 0..1 video: the burn's shape drifts slowly (0 = fixed)
  leakSprocket?: number; // 0..1 edge/lip leak: sprocket holes shade the light (periodic lobes)
  leakSeed?: number;     // the roll: fixes the leak's ragged shape (0 = the default roll)
  layerInteraction?: number; // 0..1 DIR couplers: inter-layer inhibition (colour separation, edge contrast)
  /** Turn all texture off without losing the values. */
  textureBypass?: boolean;
  /** Grain structure: a smooth field, or discrete crystals (particle model). */
  grainType?: "smooth" | "crystal";
  clump?: number;        // 0..1 crystals gather into clumps
  grainShadows?: number; // 0..2 grain amount multiplier per tone zone
  grainMids?: number;
  grainHighs?: number;
  printGrain?: number;   // 0..1 fine second layer from the print stock (does not follow gauge)
  crossover?: number;    // 0..1 non-parallel dye curves: shadows and highlights tinted opposite ways
  crossoverHue?: number; // 0..360 hue the shadows lean toward (highlights get the opposite)
  mottle?: number;       // 0..1 low-frequency, layer-uncorrelated colour blotches
  mottleFreeze?: boolean;
  halationHue?: number;  // 0..1 halation colour: 0 red, 0.5 orange, 1 amber
  flicker?: number;      // 0..1 glow and leak flicker (video only)
  edgeColor?: number;    // 0..1 inter-layer edge colour at boundaries
  /** Colour (in the LUT): gentler or harder approach to white, separate from contrast. */
  rolloff?: number;      // -1..1
  skinBright?: number;   // -1..1 skin tones only, soft-masked
  skinSat?: number;      // -1..1
  skinTint?: number;     // -1..1 toward magenta (+) or yellow (-)
  /** Adaptive skin (see skin.ts). Skin line, range and warmth are colour (in the LUT); protect and auto balance are per image (renderer). */
  skinProtect?: number;  // 0..1 restore source skin hue/colour inside the skin mask
  skinLine?: number;     // 0..1 pull skin-like hues onto the vectorscope skin line, cap skin saturation
  skinRange?: number;    // 0..1 width of the hue band treated as skin (default 0.5)
  skinWarmth?: number;   // -1..1 skin target: rosier (-) or more golden (+)
  skinAuto?: number;     // 0..1 auto skin balance strength (measured per shot)
  skinDeep?: number;     // 0..1 deep skin detail: undo the look's extra darkening of dark skin (inside the skin mask)
  /** Hidden: this shot's measured skin hue offset in degrees (auto balance). Never part of a look. */
  skinAutoHue?: number;
  /** Camera body (lens, diffusion filter, sensor, extras). Spatial: photo/video export and preview, not in LUTs. */
  cornerSoft?: number;   // 0..1 lens: corners grow softer (cheap compact lenses)
  distortion?: number;   // 0..1 lens: gentle barrel distortion
  lensFalloff?: number;  // 0..1 lens: natural light falloff toward the corners (cos^4)
  flare?: number;        // 0..1 lens: veiling flare, lifts the blacks with scene light
  mist?: number;         // 0..1 black-mist style filter: lights bleed into nearby darks
  mistSpread?: number;   // 0..1 how far the mist glow reaches
  /** Diffusion filter family (default black mist, as before). */
  mistType?: "mist" | "black" | "glimmer" | "bloom";
  glow?: number;         // 0..1 soft-glow filter: broad glow that lowers highlight contrast
  smear?: number;        // 0..1 digital sensor: vertical streaks from blown highlights
  noise?: number;        // 0..1 digital sensor noise (instead of film grain)
  flash?: number;        // 0..1 on-camera flash: bright centre, falling off, slightly cool
  tape?: number;         // 0..1 analogue video tape: low-resolution colour, line wobble, dropouts, scan lines (tape.ts)
  tapeText?: "none" | "play" | "date"; // the recorder's on-screen text
  dateStamp?: boolean;   // LED-style date in the corner
  dateCorner?: "br" | "bl" | "tr" | "tl";
  /** Hidden: the date the photo was taken, "YYYY-MM-DD" (metadata), used by the date stamp. Never part of a look. */
  stampDate?: string;
  frame?: "none" | "film" | "print" | "instant"; // border drawn around the picture
  /** The colourist's grade: wheels/CDL, log contrast, HSL before the film; finish and curves after. See grade.ts. */
  grade?: Grade;
  /**
   * Print Lab (film looks): overrides of the look's own negative, print and
   * processing. Unset = the look's own. See PRINT_LAB_KEYS and docs/LAB.md.
   */
  printNeg?: string;     // camera negative (film data id)
  printStock?: string;   // print stock id, or "scan" for a lab scan
  push?: number;         // -1 | 0 | 1 | 2 stops of development
  bleach?: number;       // 0..1 bleach bypass on the print
  flashNeg?: number;     // 0..1 pre-flash on the negative
  flashPrint?: number;   // 0..1 pre-flash on the print
  printDensity?: number; // printer points, + = darker print
  printR?: number;       // printer light trims, points (+ red = more cyan)
  printG?: number;       // (+ green = more magenta)
  printB?: number;       // (+ blue = more yellow)
  aspect: string;      // id from ASPECTS
  /** Crop framing (per photo, never part of a look): zoom ≥ 1 into the aspect's largest rectangle, and its centre in source UV. */
  cropZoom?: number;
  cropX?: number;
  cropY?: number;
  /** Swap the aspect's orientation (4:5 → 5:4). */
  cropTurn?: boolean;
  /** Straighten, degrees (−15..15), rotating the picture about the crop centre; the frame zooms just enough to hide the corners. */
  straighten?: number;
  flipH?: boolean;
  flipV?: boolean;
}

/** Per-photo framing keys: the crop and orientation belong to the photo, never to a look. */
export const FRAMING_KEYS = ["aspect", "cropZoom", "cropX", "cropY", "cropTurn", "straighten", "flipH", "flipV"] as const;

/** Everything that belongs to one photo, never to a look: framing, phone unbake and source readings. */
export const PHOTO_KEYS = [
  ...FRAMING_KEYS,
  "unbake", "sourceGain", "sceneKelvin", "sourceGamut", "stampDate", "skinAutoHue", "autoBalance", "autoGain",
] as const;

export const DEFAULT_PARAMS: LabParams = {
  exposure: 0, contrast: 0, highlights: 0, shadows: 0,
  temperature: 0, tint: 0, saturation: 0,
  look: "kinora-k1", lookStrength: 1, boldness: 1.4, unbake: 0,
  grain: 0.2, grainSize: 1, halation: 0.25, halationRadius: 0.5,
  aspect: "original",
};

/**
 * Params change for picking a look. Looks designed with texture (grain,
 * halation) bring it along, but only where the user hasn't set their own:
 * a value is replaced when it's zero or still the previous look's default.
 */
export function pickLook(p: LabParams, id: string): Partial<LabParams> {
  const prev = LOOKS.find(l => l.id === p.look)?.texture;
  const next = LOOKS.find(l => l.id === id)?.texture;
  const out: Partial<LabParams> = { look: id };
  const untouched = (v: number, d?: number) => v === 0 || (d !== undefined && Math.abs(v - d) < 1e-6);
  if (untouched(p.grain, prev?.grain)) out.grain = next?.grain ?? 0;
  if (untouched(p.halation, prev?.halation)) out.halation = next?.halation ?? 0;
  // Bodies and digital looks bring their whole camera; leaving one puts its settings back
  const prevPreset = LOOKS.find(l => l.id === p.look)?.preset;
  const nextPreset = LOOKS.find(l => l.id === id)?.preset;
  if (prevPreset) {
    const rec = out as Record<string, unknown>;
    for (const k of BODY_KEYS) if (k in prevPreset) rec[k] = undefined;
    if ("grain" in prevPreset && !nextPreset) out.grain = next?.grain ?? 0;
    if ("halation" in prevPreset && !nextPreset) out.halation = next?.halation ?? 0;
    if ("leak" in prevPreset) out.leak = 0;
    if ("softness" in prevPreset) out.softness = 0;
    // Styles bring more of the recipe: put anything else back to its default
    const handled = new Set<string>([...BODY_KEYS, "grain", "halation", "leak", "softness", "grade"]);
    for (const k of Object.keys(prevPreset)) if (!handled.has(k)) rec[k] = (DEFAULT_PARAMS as unknown as Record<string, unknown>)[k];
    // The style's grade goes too, unless it has been edited (then it's the user's grade now)
    if (prevPreset.grade && JSON.stringify(p.grade) === JSON.stringify(prevPreset.grade)) out.grade = undefined;
  }
  // Deep skin detail a film look is designed with follows the look, unless the user set their own
  const prevStock = LOOKS.find(l => l.id === p.look), nextStock = LOOKS.find(l => l.id === id);
  if (nextStock?.skinDeep !== undefined && Math.abs((p.skinDeep ?? 0) - (prevStock?.skinDeep ?? prevPreset?.skinDeep ?? 0)) < 1e-6) out.skinDeep = nextStock.skinDeep;
  else if (prevStock?.skinDeep !== undefined && Math.abs((p.skinDeep ?? 0) - prevStock.skinDeep) < 1e-6)
    out.skinDeep = nextStock?.skinDeep;
  // Print Lab overrides belong to the look they were set on: a new look starts from its own print
  const rec = out as Record<string, unknown>;
  for (const k of PRINT_LAB_KEYS) if (p[k] !== undefined) rec[k] = undefined;
  if (nextPreset) Object.assign(out, nextPreset);
  // A style's grade becomes the edit's own copy, free to change
  if (nextPreset?.grade) out.grade = JSON.parse(JSON.stringify(nextPreset.grade));
  return out;
}

// ---------- transfer helpers ----------
export const toLinear = (c: number) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
export const toSrgb = (c: number) => {
  const v = Math.min(1, Math.max(0, c));
  return v <= 0.0031308 ? 12.92 * v : 1.055 * Math.pow(v, 1 / 2.4) - 0.055;
};
const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const smooth = (e0: number, e1: number, x: number) => {
  const t = clamp01((x - e0) / (e1 - e0));
  return t * t * (3 - 2 * t);
};
const luma = (r: number, g: number, b: number) => 0.2126 * r + 0.7152 * g + 0.0722 * b;

// ---------- stocks: film-style image formation ----------
/**
 * A stock describes how scene light becomes a picture, the way a negative and
 * print do, rather than a curve laid over a finished image:
 *  - crosstalk: dye coupling between channels (>0 richer, <0 muted, -1 mono)
 *  - per-channel log offsets: the stock's color balance, in stops
 *  - per-channel contrast: slightly different gammas, so color shifts with exposure
 *  - a smooth toe and shoulder, highlight desaturation and a print-black lift
 *  - print toning: tint shadows and highlights separately
 */
export interface Stock {
  id: string; name: string; note: string;
  /** "Film" stocks are rendered by the spectral film simulator; "Classic" ones by develop(). */
  group: "Film" | "Classic";
  /** Where the look is listed in pickers. */
  section?: LookSection;
  /** Simulator chain (negative + print/scan) for Film stocks. */
  sim?: FilmStockId;
  /** Simulator options (printer lights, crossover, saturation, exposure) for this look. */
  simOpts?: FilmOptions;
  /** Display-space finishing for Film looks: hue bends and a soft shoulder/toe. */
  finish?: Finish;
  /** Texture the look is designed with; applied when the look is picked. */
  texture?: { grain: number; halation: number; grainSize?: number; halationRadius?: number };
  /** Deep skin detail the look is designed with (film stocks; styles carry it in their preset). */
  skinDeep?: number;
  /** Camera body / sensor settings applied when the look is picked (bodies and digital looks). */
  preset?: Partial<LabParams>;
  /** For bodies and styles: the look whose colour the body uses. */
  baseId?: string;
  /** Styles: the colourist's grade the style is built with (also applied when the edit has no grade of its own). */
  grade?: Grade;
  /** Styles: which family of the library the style belongs to. */
  family?: StyleFamily;
  /** Styles: the Japanese name shown alongside, and the season a seasonal look belongs to. */
  nameJa?: string;
  season?: Season;
  /** Shoulder hardness (0 = film's soft tanh shoulder, 1 = close to a digital clip). */
  knee?: number;
  contrast: number;      // overall slope of the characteristic curve
  channel: Vec3;         // per-channel slope multipliers (color crossover)
  offset: Vec3;          // per-channel balance in stops
  crosstalk: number;
  lift: number;          // print black (0 = deep black)
  peak: number;          // print white
  hiDesat: number;       // how much highlights lose color near white
  shadowTone: Vec3;      // added to shadows (display), small values
  highlightTone: Vec3;   // added to highlights (display)
}

type ClassicStock = Omit<Stock, "group" | "sim">;

/** Look picker sections, in display order. */
export const LOOK_SECTIONS = ["Signature", "Styles", "Bodies", "Cinema", "Photo", "Slide & Instant", "Black & White", "Digital", "Classic"] as const;
export type LookSection = typeof LOOK_SECTIONS[number];
export const sectionOf = (s: Stock): LookSection => s.section ?? (s.group === "Classic" ? "Classic" : "Cinema");

/**
 * Display-space finishing applied after the film simulation. Hue bends nudge
 * green and blue hues toward cyan (degrees, signed toward 180); chroma scales
 * saturation; toe lifts the deepest blacks just enough to keep detail; shoulder
 * eases the brightest values into white.
 */
export interface Finish {
  greenBend: number; blueBend: number; chroma: number; toe: number; shoulder: number; warmMid?: number; midContrast?: number;
  /** Print colour in the shadows / highlights as an OkLab [a, b] push; both fade to zero at mid grey, so grey stays neutral. */
  shadowTint?: [number, number]; highlightTint?: [number, number];
  /** Matte black: raises the floor of the print (OkLab L). */
  fade?: number;
  /** Extra chroma where colours are already strong (>1) or calmer there (<1): slide punch vs. pastel. */
  chromaHi?: number;
  /** Red/orange hues bent toward magenta (−) or yellow (+), degrees. */
  redBend?: number;
}

/** The neutral base every look mixes against (look strength / boldness). */
const NEUTRAL: Stock = { id: "neutral", group: "Classic", name: "Kinora Neutral", note: "Filmic roll-off with true color. A clean base for everything else.",
  contrast: 1.2, channel: [1, 1, 1], offset: [0, 0, 0], crosstalk: 0.04, lift: 0.004, peak: 0.995, hiDesat: 0.35, shadowTone: [0, 0, 0], highlightTone: [0, 0, 0] };

/**
 * Film stocks: physically based negative -> print -> projection (or negative ->
 * scan) simulation from published datasheet data. Film data and pipeline adapted
 * from spectral_film_lut by Jan Lohse (MIT); see ./filmsim. Names are our own.
 */
const film = (id: string, name: string, sim: FilmStockId, note: string, section: LookSection = "Cinema", simOpts?: FilmOptions): Stock =>
  ({ ...NEUTRAL, id, name, note, group: "Film", sim, section, ...(simOpts ? { simOpts } : {}) });

/**
 * K-1 Kinora Print: the house look. A daylight cinema negative printed on
 * projection stock, timed slightly warm, with restrained colour, cyan-leaning
 * greens and blues, dense blacks that keep detail and a long soft shoulder.
 */
export const SIGNATURE: Stock = {
  ...NEUTRAL, id: "kinora-k1", group: "Film", section: "Signature", name: "K-1 Kinora Print", sim: "kodak5207-2383",
  note: "The Kinora house look: dense print blacks with detail, soft highlights, even warm skin, quiet cyan-leaning greens and blues.",
  simOpts: { crossover: 0.15, saturation: 0.92 },
  texture: { grain: 0.2, halation: 0.25, grainSize: 1, halationRadius: 0.5 },
};

export const FILM_LOOKS: Stock[] = [
  SIGNATURE,
  film("film-250d", "N-250D Day Cine", "kodak5207-2383", "Daylight cinema negative on a projection print: clean skin, dense blacks, warm-neutral highlights."),
  film("film-500t", "N-500T Night Cine", "kodak5219-2383", "Fast tungsten negative printed for the screen: rich night shadows, glowing practicals."),
  film("film-200t", "N-200T Tungsten", "kodak5213-2383", "Mid-speed tungsten negative on print: crisp contrast and controlled highlights."),
  film("film-50d", "N-50D Fine Day", "kodak5203-2393", "Slow daylight negative on a premium print: fine detail, deep saturated color."),
  film("film-e500", "E-500 Soft Cine", "fujiEterna500-3513di", "Soft, low-saturation cinema negative on a gentle print: muted greens, quiet highlights."),
  film("film-5277", "N-320T Low Light", "kodak5277-2383", "Modern 320-speed tungsten cine negative on print: clean shadows, warm practicals, soft contrast."),
  film("film-5293", "X-200T Nineties", "kodak5293-2383", "1990s tungsten cine negative on print: punchier contrast and a slightly harder, saturated edge."),
  film("film-5248", "X-100T Eighties", "kodakExr5248-2383", "1980s 100-speed cine negative on print: fine grain, firm blacks, classic warm skin."),
  film("film-5247", "C-125 Seventies", "kodak5247ii-2383", "1970s cine negative on print: denser color, richer reds and a vintage studio feel."),
  film("film-5250", "C-50 Classic Day", "kodak5250-2383", "Early slow daylight cine negative on print: saturated, bright and a little old-Hollywood."),
  film("film-5206", "B-200D Bright Day", "kodak5206-2383", "Bright daylight cine negative on print: lively color and crisp, clean highlights."),
  film("film-e500v", "E-500V Vivid Cine", "fujiEterna500Vivid-3513di", "The vivid version of the soft cine negative: more color and contrast, still gentle highlights."),
  film("film-p400", "P-400 Portrait", "kodakPortra400-scan", "Portrait negative, lab scanned: forgiving latitude, warm natural skin, pastel highlights.", "Photo"),
  film("film-p160", "P-160 Natural", "kodakPortra160-scan", "Fine-grain portrait negative scan: soft contrast and true-to-life color.", "Photo"),
  film("film-p800", "P-800 Night Portrait", "kodakPortra800-scan", "Fast portrait negative scan: warm skin under low light, open shadows.", "Photo"),
  film("film-g200", "G-200 Golden", "kodakGold200-scan", "Consumer daylight negative scan: warm golden cast, punchy reds and yellows.", "Photo"),
  film("film-u400", "U-400 Everyday", "kodakUltramax400-scan", "Drugstore 400-speed negative scan: warm, saturated, a little nostalgic.", "Photo"),
  film("film-e100", "E-100 Vivid", "kodakEktar100-scan", "Fine-grain vivid negative scan: saturated color, clean blues, crisp contrast.", "Photo"),
  film("film-h400", "H-400 Pastel", "fujiPro400h-scan", "Pastel portrait negative scan: airy highlights, cool-leaning greens, gentle skin.", "Photo"),
  film("film-s400", "S-400 Street", "fujiSuperiaXtra400-scan", "Everyday 400-speed negative scan: snappy contrast, bright greens, street-photo color.", "Photo"),
  film("film-c200", "C-200 Cool Day", "fujiC200-scan", "Budget daylight negative scan: cool greens and blues, slightly magenta skin, very 2000s.", "Photo"),
  film("film-r100", "R-100 True Color", "fujiReala-scan", "Accurate-color 100-speed negative scan: faithful skin and neutral greys.", "Photo"),
  film("film-160c", "P-160C Crisp", "fujiPro160c-scan", "Higher-contrast portrait negative scan: crisp edges, cleaner color separation.", "Photo"),
  film("film-160s", "P-160S Soft Skin", "fujiPro160s-scan", "Low-contrast portrait negative scan: soft, even skin and calm color.", "Photo"),
  film("film-n1600", "N-1600 Low Light", "fujiNatura1600-scan", "Very fast negative scan made for available light: natural, slightly cool night color.", "Photo"),
  film("film-a100", "A-100 Holiday", "agfaVista100-scan", "Consumer European negative scan: bright reds, warm sun, holiday-snapshot color.", "Photo"),
  film("film-p400p", "P-400 Paper Print", "kodakPortra400-endura", "Portrait negative printed on color paper: richer reds, denser blacks, darkroom feel.", "Photo"),
  film("film-h400p", "H-400 Paper Print", "fujiPro400h-dp2", "Pastel negative printed on archival color paper: soft and clean with a paper-white glow.", "Photo"),
  { ...film("film-v50", "V-50 Saturated Slide", "fujiVelvia50-slide", "Slow, saturated slide film: deep blacks, vivid landscapes, little room in the highlights.", "Slide & Instant", { exposure: -0.3 }), skinDeep: 0.7 },
  film("film-r100f", "R-100F Neutral Slide", "fujiProvia100f-slide", "Neutral slide film: accurate color with slide-film snap.", "Slide & Instant", { exposure: -0.3 }),
  film("film-e100d", "E-100D Clean Slide", "kodakEktachrome100d-slide", "Clean daylight slide film: crisp contrast, cool-neutral color, bright whites.", "Slide & Instant", { exposure: -0.3 }),
  film("film-k64", "K-64 Vintage Slide", "kodachrome64-slide", "The classic mid-century slide look: dense reds, deep shadows, warm vintage color.", "Slide & Instant", { exposure: -0.3 }),
  film("film-inst", "I-1000 Instant", "fujiInstax-slide", "Instant print: soft contrast, warm skin, pale sky and a dreamy, slightly faded feel.", "Slide & Instant", { exposure: -0.8 }),
  film("film-pa100", "F-100 Peel-Apart", "fujiFp100c-slide", "Peel-apart instant film: soft creamy color and gentle, low-contrast highlights.", "Slide & Instant", { exposure: -0.8 }),
  film("film-ir40", "IR-40 False Color", "kodakAerochrome-slide", "Color-infrared style false color: reds turn gold, greens go strange. A surreal effect look.", "Slide & Instant"),
  film("film-m400", "M-400 Grit", "kodakTriX400-2302", "Classic 400-speed black and white negative printed on B&W print film: gritty mids, bright whites.", "Black & White"),
  film("film-m250", "M-250 Cine Mono", "kodak5222-2302", "Black and white cinema negative on B&W print film: smooth tones, deep blacks, silvery highlights.", "Black & White"),
];

/**
 * Per-look character on top of the simulation: what makes each stock read as
 * itself at a glance. The simulator gets the physics right, but several stocks
 * land close together once printed; these finishes push each toward its
 * identity (print tints fade out at mid grey, so grey stays neutral).
 */
const CHARACTER: Record<string, Pick<Stock, "finish" | "simOpts" | "texture">> = {
  "kinora-k1": {
    finish: { greenBend: 30, blueBend: 18, chroma: 0.86, toe: 0.012, shoulder: 0.4, warmMid: 0.45, midContrast: 0.34, shadowTint: [-0.022, -0.012], highlightTint: [0.008, 0.016] },
  },
  "film-250d": {
    finish: { greenBend: -6, blueBend: -2, chroma: 1.14, chromaHi: 1.05, toe: 0.01, shoulder: 0.25, midContrast: 0.06, highlightTint: [0.004, 0.012] },
  },
  "film-500t": {
    simOpts: { crossover: 0.35 },
    finish: { greenBend: 0, blueBend: 0, chroma: 0.76, toe: 0.025, shoulder: 0.5, midContrast: -0.08, fade: 0.04, shadowTint: [-0.012, 0.01], highlightTint: [0.02, 0.04] },
    texture: { grain: 0.32, halation: 0.55, grainSize: 1.15, halationRadius: 0.6 },
  },
  "film-p400": {
    finish: { greenBend: 6, blueBend: 6, chroma: 0.84, chromaHi: 0.85, toe: 0.05, shoulder: 0.55, midContrast: -0.18, warmMid: 0.2, fade: 0.025, shadowTint: [0.004, -0.008], highlightTint: [0.01, 0.016] },
    texture: { grain: 0.18, halation: 0.12, grainSize: 0.95, halationRadius: 0.5 },
  },
  "film-e100": {
    finish: { greenBend: -6, blueBend: -5, chroma: 1.22, chromaHi: 1.12, toe: 0, shoulder: 0.25, midContrast: 0.24, shadowTint: [-0.004, -0.012] },
    texture: { grain: 0.1, halation: 0.1, grainSize: 0.85, halationRadius: 0.4 },
  },
  "film-v50": {
    finish: { greenBend: -10, blueBend: -6, chroma: 1.3, chromaHi: 1.2, toe: -0.01, shoulder: 0.15, midContrast: 0.34, redBend: -6, shadowTint: [0.012, -0.016] },
    texture: { grain: 0.08, halation: 0.05, grainSize: 0.8, halationRadius: 0.4 },
  },
};
for (const s of FILM_LOOKS) {
  const c = CHARACTER[s.id]; if (!c) continue;
  if (c.finish) s.finish = c.finish;
  if (c.simOpts) s.simOpts = { ...s.simOpts, ...c.simOpts };
  if (c.texture) s.texture = c.texture;
}

const CLASSIC: ClassicStock[] = [
  { id: "cine-day", name: "Cine Daylight", note: "Cinema negative printed warm: rich skin, cyan-leaning shadows, creamy highlights.",
    contrast: 1.32, channel: [1.03, 1, 0.94], offset: [0.04, 0, -0.05], crosstalk: 0.14, lift: 0.012, peak: 0.985, hiDesat: 0.55, shadowTone: [-0.012, 0.004, 0.014], highlightTone: [0.018, 0.008, -0.016] },
  { id: "cine-night", name: "Cine Tungsten", note: "Night stock under practicals: deep cool shadows, amber highlights, gentle halo-friendly roll-off.",
    contrast: 1.4, channel: [1.05, 1, 0.92], offset: [0.02, 0.01, 0.06], crosstalk: 0.12, lift: 0.006, peak: 0.98, hiDesat: 0.6, shadowTone: [-0.016, 0.006, 0.02], highlightTone: [0.024, 0.01, -0.02] },
  { id: "print", name: "Theatrical Print", note: "Dense projection-print contrast with saturated, slightly warm color.",
    contrast: 1.58, channel: [1.02, 1, 0.96], offset: [0.03, 0, -0.03], crosstalk: 0.22, lift: 0.002, peak: 0.975, hiDesat: 0.5, shadowTone: [-0.006, 0.004, 0.01], highlightTone: [0.012, 0.004, -0.01] },
  { id: "soft-neg", name: "Soft Negative", note: "Low-contrast scan: lifted, milky blacks and gentle pastel color.",
    contrast: 0.95, channel: [1, 1.01, 1.02], offset: [0.02, 0.01, 0], crosstalk: -0.08, lift: 0.05, peak: 0.97, hiDesat: 0.45, shadowTone: [0.004, 0.01, 0.012], highlightTone: [0.012, 0.006, -0.006] },
  { id: "faded", name: "Faded Warm", note: "Sun-faded print: matte blacks, warm cast, quiet greens.",
    contrast: 1.05, channel: [0.98, 1, 1.04], offset: [0.06, 0.02, -0.08], crosstalk: -0.15, lift: 0.07, peak: 0.95, hiDesat: 0.4, shadowTone: [0.012, 0.006, -0.004], highlightTone: [0.016, 0.006, -0.014] },
  { id: "reversal", name: "Reversal", note: "Slide-film punch: high contrast, dense saturated color, crisp blacks.",
    contrast: 1.75, channel: [1, 1, 1.02], offset: [0, 0, 0.01], crosstalk: 0.34, lift: 0, peak: 0.99, hiDesat: 0.3, shadowTone: [0, 0, 0.006], highlightTone: [0.004, 0.004, 0] },
  { id: "moody", name: "Moody Green", note: "Muted, cool-green shadows and restrained highlights.",
    contrast: 1.3, channel: [0.97, 1.01, 1], offset: [-0.03, 0.03, 0], crosstalk: -0.2, lift: 0.025, peak: 0.96, hiDesat: 0.55, shadowTone: [-0.012, 0.012, 0.004], highlightTone: [0.01, 0.008, -0.008] },
  { id: "bleach", name: "Silver Retain", note: "Bleach-bypass grit: low color, hard contrast, metallic highlights.",
    contrast: 1.7, channel: [1, 1, 1], offset: [0, 0, 0], crosstalk: -0.6, lift: 0.004, peak: 0.98, hiDesat: 0.7, shadowTone: [0, 0, 0.006], highlightTone: [0.004, 0.004, 0] },
  { id: "mono", name: "Mono Silver", note: "Black and white with a deep toe and a soft, bright shoulder.",
    contrast: 1.55, channel: [1, 1, 1], offset: [0, 0, 0], crosstalk: -1, lift: 0.006, peak: 0.985, hiDesat: 0, shadowTone: [0, 0, 0], highlightTone: [0.004, 0.002, -0.002] },
];

/**
 * Digital sensor eras: compact digital cameras, not film. A CCD compact renders
 * deep, saturated colour with clean, slightly cyan highlights that clip hard;
 * an early digital camera is cooler and flatter. Both carry sensor noise instead
 * of grain (set when picked).
 */
const DIGITAL: Stock[] = [
  { ...NEUTRAL, group: "Classic", section: "Digital", id: "dig-ccd", name: "D-12 Pocket CCD",
    note: "A small CCD compact: deep, saturated colour, clean cyan-leaning highlights that clip hard, crisp and noisy rather than grainy.",
    contrast: 1.32, channel: [1, 1, 1.02], offset: [-0.02, 0, 0.03], crosstalk: 0.3, lift: 0.004, peak: 0.995, hiDesat: 0.12,
    shadowTone: [-0.004, 0, 0.007], highlightTone: [-0.012, 0.004, 0.016], knee: 0.85,
    preset: { grain: 0, halation: 0, noise: 0.35, smear: 0.25, softness: 0, gauge: "35" } },
  { ...NEUTRAL, group: "Classic", section: "Digital", id: "dig-early", name: "D-03 Early Digital",
    note: "An early 2000s digital camera: cool, flat and a little noisy, with highlights that give up suddenly.",
    contrast: 1.18, channel: [1, 1, 1], offset: [-0.04, 0, 0.06], crosstalk: -0.06, lift: 0.02, peak: 0.985, hiDesat: 0.25,
    shadowTone: [0, 0.004, 0.01], highlightTone: [-0.006, 0, 0.01], knee: 0.6,
    preset: { grain: 0, halation: 0, noise: 0.55, smear: 0.2, softness: 0.15, gauge: "35" } },
];

/** Settings a camera body owns; picking a body sets them, leaving one clears them. */
export const BODY_KEYS = ["cornerSoft", "distortion", "lensFalloff", "flare", "mist", "mistSpread", "mistType", "glow", "smear", "noise", "flash", "dateStamp", "dateCorner", "frame", "tape", "tapeText"] as const;

/** A whole camera: a film or digital look plus lens, filter and extras. Names are Kinora's own. */
function body(id: string, name: string, baseId: string, note: string, preset: Partial<LabParams>): Stock {
  const base = [...FILM_LOOKS, ...DIGITAL].find(l => l.id === baseId)!;
  return { ...base, id, name, note, section: "Bodies", baseId, preset, texture: undefined, skinDeep: undefined };
}
const BODIES: Stock[] = [
  body("body-c35-day", "Compact 35 · Day", "film-p400", "A pocket 35mm film compact in daylight: soft corners, a little falloff, portrait film scanned at the lab.",
    { cornerSoft: 0.45, distortion: 0.25, lensFalloff: 0.45, flare: 0.15, grain: 0.35, grainSize: 1.1, halation: 0.15, gauge: "35", frame: "none" }),
  body("body-c35-flash", "Compact 35 · Flash night", "film-u400", "The same compact at night with the flash up: bright subject, dark falloff behind, cool flash light, date in the corner.",
    { cornerSoft: 0.4, distortion: 0.25, lensFalloff: 0.35, flash: 0.75, grain: 0.45, grainSize: 1.15, halation: 0.25, gauge: "35", dateStamp: true, dateCorner: "br" }),
  body("body-pocket-ccd", "Pocket CCD", "dig-ccd", "A 2000s pocket digital camera: punchy colour, hard highlights with streaks, sensor noise, slightly soft corners.",
    { cornerSoft: 0.3, lensFalloff: 0.2, smear: 0.25, noise: 0.35, grain: 0, halation: 0, dateStamp: true, dateCorner: "br" }),
  body("body-mist", "Mist Compact", "kinora-k1", "A compact with a black-mist filter: lights bloom softly into the shadows, contrast eases, detail stays sharp.",
    { mist: 0.55, mistSpread: 0.5, cornerSoft: 0.2, lensFalloff: 0.3, grain: 0.22, halation: 0.2, gauge: "35" }),
  body("body-disposable", "Disposable", "film-g200", "A single-use plastic camera: soft wide lens, strong corner falloff, flash, warm consumer film, the odd light leak.",
    { cornerSoft: 0.75, distortion: 0.5, lensFalloff: 0.7, flash: 0.45, flare: 0.25, leak: 0.12, grain: 0.5, grainSize: 1.3, halation: 0.2, gauge: "35" }),
  body("body-instant", "Instant Frame", "film-inst", "An instant print in its frame: soft, dreamy colour, gentle glow and the thick white border.",
    { glow: 0.35, cornerSoft: 0.35, lensFalloff: 0.4, grain: 0.15, halation: 0.1, frame: "instant" }),
];

/**
 * The style library (see styles.ts): a base look plus a grade, texture and body
 * settings. Picking one applies the whole recipe as editable settings.
 */
const STYLES: Stock[] = STYLE_RECIPES.map(r => {
  const base = [...FILM_LOOKS, ...DIGITAL, NEUTRAL, ...CLASSIC.map(s => ({ ...s, group: "Classic" as const }))].find(l => l.id === r.base);
  if (!base) throw new Error(`Style ${r.id}: unknown base ${r.base}`);
  const st: Stock = { ...base, id: r.id, name: r.name, note: r.note, section: "Styles", family: r.family, baseId: r.base, grade: r.grade, skinDeep: undefined, nameJa: r.nameJa, season: r.season,
    preset: { ...r.preset, grade: r.grade } };
  // Print Lab recipe: the style's own negative, print and process. The base look's
  // display finish is tuned to its own negative and print, so it goes when either changes.
  const bs = base as Stock;
  if (r.film && bs.sim) {
    st.simOpts = { ...bs.simOpts, ...r.film };
    const own = resolveChain(bs.sim, bs.simOpts), now = resolveChain(bs.sim, st.simOpts);
    if (own.negative !== now.negative || own.print !== now.print) st.finish = r.finish;
    else if (r.finish) st.finish = r.finish;
  }
  return st;
});
export const STYLES_BY_FAMILY = (() => {
  const fams = Array.from(new Set(STYLES.map(s => s.family!)));
  return fams.map(family => ({ family, looks: STYLES.filter(s => s.family === family) }));
})();

/** Every look: film-simulated stocks first (the default group), then the hand-designed Classic set. */
export const LOOKS: Stock[] = [...FILM_LOOKS, ...STYLES, ...BODIES, ...DIGITAL, NEUTRAL, ...CLASSIC.map(s => ({ ...s, group: "Classic" as const }))];

/** Looks grouped by picker section, in display order (empty sections dropped). */
export const LOOKS_BY_SECTION: { section: LookSection; looks: Stock[] }[] =
  LOOK_SECTIONS.map(section => ({ section, looks: LOOKS.filter(l => sectionOf(l) === section) })).filter(g => g.looks.length);

const MID = 0.18; // scene middle grey

/** Scene-linear RGB in, display-linear RGB out. */
function develop(lin: Vec3, s: Stock, contrastAdj: number): Vec3 {
  // Dye coupling: push channels apart from (or toward) their luminance in linear light
  const y = luma(lin[0], lin[1], lin[2]);
  let c = lin.map(v => Math.max(0, y + (v - y) * (1 + s.crosstalk))) as Vec3;

  // Characteristic curve, built in stops around middle grey: linear through the
  // midtones (slope = contrast), then a tanh toe and shoulder that approach
  // print black and print white without ever clipping
  const ceil = Math.log2(s.peak / MID), floor = 8;
  c = c.map((v, i) => {
    const a = Math.max(0.4, s.contrast * s.channel[i] * (1 + contrastAdj * 0.6));
    const e = Math.log2(Math.max(v, 1e-7) / MID) + s.offset[i];
    let g: number;
    if (e >= 0 && s.knee) {
      // Harder shoulder (digital sensors): x / (1 + x^n)^(1/n), n grows with the knee
      const x = (a * e) / ceil, n = 1 + s.knee * 5;
      g = ceil * x / Math.pow(1 + Math.pow(x, n), 1 / n);
    } else g = e >= 0 ? ceil * Math.tanh((a * e) / ceil) : floor * Math.tanh((a * e) / floor);
    return MID * Math.pow(2, g);
  }) as Vec3;

  // Highlights lose color as they approach paper white, like a real print
  const yl = luma(c[0], c[1], c[2]);
  const d = smooth(0.45, 0.95, yl) * s.hiDesat;
  return c.map(v => mix(v, yl, d)) as Vec3;
}

/** Print black, applied to the encoded image so the lift reads the same on every stock. */
const printBlack = (o: Vec3, s: Stock) => o.map(v => s.lift + (1 - s.lift) * v) as Vec3;

function toneSplit(o: Vec3, s: Stock): Vec3 {
  const l = luma(o[0], o[1], o[2]);
  const ws = 1 - smooth(0.0, 0.5, l), wh = smooth(0.5, 1.0, l);
  return o.map((v, i) => clamp01(v + s.shadowTone[i] * ws * 2 + s.highlightTone[i] * wh * 2)) as Vec3;
}

function sat(c: Vec3, s: number): Vec3 {
  const l = luma(c[0], c[1], c[2]);
  return [mix(l, c[0], s), mix(l, c[1], s), mix(l, c[2], s)].map(clamp01) as Vec3;
}

// ---------- reference matching (Lab-space statistics transfer) ----------
export function srgbToLab(c: Vec3): Vec3 {
  const r = toLinear(c[0]), g = toLinear(c[1]), b = toLinear(c[2]);
  const x = (0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047, yy = 0.2126 * r + 0.7152 * g + 0.0722 * b, z = (0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883;
  const f = (t: number) => (t > 216 / 24389 ? Math.cbrt(t) : (24389 / 27 * t + 16) / 116);
  const fx = f(x), fy = f(yy), fz = f(z);
  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
}
export function labToSrgb(l: Vec3): Vec3 {
  const fy = (l[0] + 16) / 116, fx = fy + l[1] / 500, fz = fy - l[2] / 200;
  const inv = (t: number) => (t * t * t > 216 / 24389 ? t * t * t : (116 * t - 16) / (24389 / 27));
  const x = inv(fx) * 0.95047, yy = inv(fy), z = inv(fz) * 1.08883;
  return [toSrgb(3.2406 * x - 1.5372 * yy - 0.4986 * z), toSrgb(-0.9689 * x + 1.8758 * yy + 0.0415 * z), toSrgb(0.0557 * x - 0.204 * yy + 1.057 * z)];
}

export interface LabStats { mean: Vec3; std: Vec3 }

/** Mean and spread of an image in CIE Lab, from RGBA pixels (sampled for speed). */
export function imageStats(px: Uint8ClampedArray, map?: (c: Vec3) => Vec3): LabStats {
  const n = px.length / 4, step = Math.max(1, Math.floor(n / 40000));
  const sum = [0, 0, 0], sq = [0, 0, 0]; let k = 0;
  for (let i = 0; i < n; i += step) {
    let c: Vec3 = [px[i * 4] / 255, px[i * 4 + 1] / 255, px[i * 4 + 2] / 255];
    if (map) c = map(c);
    const l = srgbToLab(c);
    for (let j = 0; j < 3; j++) { sum[j] += l[j]; sq[j] += l[j] * l[j]; }
    k++;
  }
  const mean = sum.map(v => v / k) as Vec3;
  return { mean, std: sq.map((v, j) => Math.sqrt(Math.max(1e-6, v / k - mean[j] * mean[j]))) as Vec3 };
}

/**
 * Bake a look that moves the source photo's color statistics onto a reference's.
 * It's a global transform, so it travels as a LUT; ratios are clamped so an odd
 * reference can't tear the image apart.
 */
export function matchLut(src: LabStats, ref: LabStats, title: string, size = 33): CustomLut {
  // Copy the reference's colour fully, but its brightness only partly: a daylight
  // reference shouldn't turn a night shot into day, or blow out its highlights
  const ratio = src.std.map((s, j) => {
    const r = ref.std[j] / s;
    return j === 0 ? Math.min(1.25, Math.max(0.8, r)) : Math.min(2, Math.max(0.5, r));
  });
  const target = ref.mean.map((m, j) => (j === 0 ? src.mean[0] + (m - src.mean[0]) * 0.3 : m)) as Vec3;
  const data = new Float32Array(size ** 3 * 3), st = 1 / (size - 1);
  let i = 0;
  for (let b = 0; b < size; b++) for (let g = 0; g < size; g++) for (let r = 0; r < size; r++) {
    const l = srgbToLab([r * st, g * st, b * st]);
    const m = l.map((v, j) => (v - src.mean[j]) * ratio[j] + target[j]) as Vec3;
    m[0] = Math.min(100, Math.max(0, m[0]));
    const o = labToSrgb(m);
    data[i++] = clamp01(o[0]); data[i++] = clamp01(o[1]); data[i++] = clamp01(o[2]);
  }
  return { size, data, title };
}

// ---------- custom .cube import ----------
export interface CustomLut { size: number; data: Float32Array; title: string }

export function parseCube(text: string, title = "Imported LUT"): CustomLut {
  let size = 0; const vals: number[] = [];
  let min: Vec3 = [0, 0, 0], max: Vec3 = [1, 1, 1];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const [key, ...rest] = line.split(/\s+/);
    if (key === "LUT_3D_SIZE") size = parseInt(rest[0], 10);
    else if (key === "LUT_1D_SIZE") throw new Error("1D LUTs aren't supported. Use a 3D .cube file.");
    else if (key === "DOMAIN_MIN") min = rest.map(Number) as Vec3;
    else if (key === "DOMAIN_MAX") max = rest.map(Number) as Vec3;
    else if (key === "TITLE") title = rest.join(" ").replace(/"/g, "") || title;
    else if (/^[-\d.]/.test(key)) vals.push(Number(key), Number(rest[0]), Number(rest[1]));
  }
  if (size < 2 || vals.length !== size ** 3 * 3) throw new Error("That file isn't a valid 3D .cube LUT.");
  if (min.some(v => v !== 0) || max.some(v => v !== 1)) throw new Error("Only 0–1 domain .cube files are supported.");
  return { size, data: new Float32Array(vals), title };
}

export function sampleCustom(lut: CustomLut, c: Vec3): Vec3 {
  const n = lut.size, d = lut.data, m = n - 1;
  const f = c.map(v => clamp01(v) * m);
  const i0 = f.map(v => Math.min(m - 1, Math.floor(v)));
  const t = f.map((v, k) => v - i0[k]);
  const at = (r: number, g: number, b: number, ch: number) => d[((b * n + g) * n + r) * 3 + ch];
  const out: Vec3 = [0, 0, 0];
  for (let ch = 0; ch < 3; ch++) {
    const [r, g, b] = i0, [tr, tg, tb] = t;
    const c00 = mix(at(r, g, b, ch), at(r + 1, g, b, ch), tr), c10 = mix(at(r, g + 1, b, ch), at(r + 1, g + 1, b, ch), tr);
    const c01 = mix(at(r, g, b + 1, ch), at(r + 1, g, b + 1, ch), tr), c11 = mix(at(r, g + 1, b + 1, ch), at(r + 1, g + 1, b + 1, ch), tr);
    out[ch] = mix(mix(c00, c10, tg), mix(c01, c11, tg), tb);
  }
  return out;
}

/** A photo (RGBA) through a LUT, memoised per colour (small photos repeat colours a lot). */
export function lutPixels(src: Uint8ClampedArray, lut: CustomLut): Uint8ClampedArray {
  const out = new Uint8ClampedArray(src.length), memo = new Map<number, Vec3>();
  for (let i = 0; i < src.length; i += 4) {
    const key = (src[i] << 16) | (src[i + 1] << 8) | src[i + 2];
    let v = memo.get(key);
    if (!v) { v = sampleCustom(lut, [src[i] / 255, src[i + 1] / 255, src[i + 2] / 255]); memo.set(key, v); }
    out[i] = v[0] * 255 + 0.5; out[i + 1] = v[1] * 255 + 0.5; out[i + 2] = v[2] * 255 + 0.5; out[i + 3] = 255;
  }
  return out;
}

/** Push a stock further from (or back toward) the neutral base. */
function scaleStock(s: Stock, k: number): Stock {
  if (k === 1 || s.id === NEUTRAL.id || s.sim) return s;
  const n = NEUTRAL;
  return {
    ...s,
    contrast: Math.max(0.5, n.contrast + (s.contrast - n.contrast) * k),
    channel: s.channel.map(v => 1 + (v - 1) * k) as Vec3,
    offset: s.offset.map(v => v * k) as Vec3,
    crosstalk: Math.max(-1, Math.min(1, n.crosstalk + (s.crosstalk - n.crosstalk) * k)),
    lift: Math.min(0.2, s.lift * k),
    hiDesat: Math.min(1, s.hiDesat * k),
    shadowTone: s.shadowTone.map(v => v * k) as Vec3,
    highlightTone: s.highlightTone.map(v => v * k) as Vec3,
  };
}

/**
 * Phones bake a steep S-curve and extra saturation into JPEG/HEIC. Easing both
 * back gives the stock flatter, more negative-like material to develop.
 */
function unbakePhone(c: Vec3, u: number): Vec3 {
  if (!u) return c;
  const flat = c.map(v => clamp01(v - 0.45 * u * (v - 0.5) * (1 - Math.abs(2 * v - 1)))) as Vec3;
  return sat(flat, 1 - 0.18 * u);
}

// ---------- film simulation ----------
const DEFAULT_BOLDNESS = DEFAULT_PARAMS.boldness ?? 1.4;

/**
 * Scene-linear in, display sRGB out, through the stock's simulated film chain.
 * Uses the stock's cached log-domain LUT when it's baked (bakeLut and the
 * exporters bake it up front); a handful of one-off calls such as swatches run
 * the simulator directly instead of paying for a bake.
 */
function filmDevelop(lin: Vec3, s: Stock, contrastAdj: number, pl: { opts?: FilmOptions; finish: boolean }): Vec3 {
  // Contrast acts like push/pull: scale scene log exposure around middle grey
  const k = 1 + contrastAdj * 0.5;
  const pushed = k === 1 ? lin : lin.map(v => MID * Math.pow(Math.max(v, 0) / MID, k)) as Vec3;
  const lut = peekFilmLut(s.sim!, 33, pl.opts);
  const out = lut ? sampleFilmLut(lut, pushed) : simulateFilm(pushed, s.sim!, pl.opts);
  return s.finish && pl.finish ? applyFinish(out, s.finish) : out;
}

// ---------- Print Lab ----------
/** The LabParams that make up Print Lab (all optional; unset = the look's own). */
export const PRINT_LAB_KEYS = ["printNeg", "printStock", "push", "bleach", "flashNeg", "flashPrint", "printDensity", "printR", "printG", "printB"] as const;
export type PrintLabKey = typeof PRINT_LAB_KEYS[number];

/** The film options a look renders with once the edit's Print Lab overrides are applied. */
function printLabOpts(p: LabParams, s: Stock): FilmOptions | undefined {
  if (!PRINT_LAB_KEYS.some(k => p[k] !== undefined)) return s.simOpts;
  const o: FilmOptions = { ...s.simOpts };
  if (p.printNeg !== undefined) o.negative = p.printNeg;
  if (p.printStock !== undefined) o.print = p.printStock === "scan" ? null : p.printStock;
  if (p.push !== undefined) o.push = p.push;
  if (p.bleach !== undefined) o.bleach = p.bleach;
  if (p.flashNeg !== undefined) o.flashNeg = p.flashNeg;
  if (p.flashPrint !== undefined) o.flashPrint = p.flashPrint;
  if (p.printDensity !== undefined) o.printDensity = p.printDensity;
  if (p.printR !== undefined || p.printG !== undefined || p.printB !== undefined) {
    const t = s.simOpts?.printTrims ?? [0, 0, 0];
    o.printTrims = [p.printR ?? t[0], p.printG ?? t[1], p.printB ?? t[2]];
  }
  return o;
}

const plCache = new WeakMap<LabParams, { look: string; opts?: FilmOptions; finish: boolean }>();
/**
 * Print Lab for one edit (cached per params object, since transform() runs per
 * LUT node): the effective film options, and whether the look's own display
 * finish still applies. The finish is tuned to the look's own negative and print,
 * so it's dropped once either is swapped; process options keep it.
 */
function printLabFor(p: LabParams, s: Stock): { opts?: FilmOptions; finish: boolean } {
  const hit = plCache.get(p);
  if (hit && hit.look === s.id) return hit;
  const opts = printLabOpts(p, s);
  let finish = true;
  if (opts !== s.simOpts && s.sim) {
    const own = resolveChain(s.sim, s.simOpts), now = resolveChain(s.sim, opts);
    finish = own.negative === now.negative && own.print === now.print;
  }
  const v = { look: s.id, opts, finish };
  plCache.set(p, v);
  return v;
}

/** Kinora's name for each camera negative (from the film look built on it), for the Print Lab pickers. */
export const PRINT_NEGATIVES: { id: string; name: string; kind: "Cinema" | "Photo" | "Black & White" }[] = PRINT_LAB_NEGATIVES.map(id => {
  const uses = FILM_LOOKS.filter(l => l.sim && FILM_STOCKS[l.sim].negative === id);
  const look = uses.find(l => l.section !== "Signature") ?? uses[0];
  const name = look ? look.name : id;
  const kind = isBwFilm(id) ? "Black & White" as const : look && look.section === "Photo" ? "Photo" as const : "Cinema" as const;
  return { id, name, kind };
});
/** Print stocks by Kinora name. "scan" is a lab scan (no print). */
export const PRINT_STOCKS: { id: string; name: string; note: string }[] = [
  { id: "kodak2383", name: "Standard projection print", note: "The common cinema release print: dense blacks, warm-neutral highlights, rich contrast." },
  { id: "kodak2393", name: "Premium projection print", note: "The premium release print: deeper blacks, a touch more saturation and snap." },
  { id: "fuji3513di", name: "Soft projection print", note: "A gentler print for digital intermediates: softer contrast, calmer colour." },
  { id: "kodakEndura", name: "Portrait colour paper", note: "Colour paper for portraits: clean whites, smooth skin, paper-white highlights." },
  { id: "fujiCaDp2", name: "Archival colour paper", note: "Archival colour paper: crisp, slightly cooler colour and a bright white." },
  { id: "scan", name: "Lab scan (no print)", note: "The negative scanned and inverted, like a photo lab scan." },
  { id: BW_PRINT, name: "B&W print film", note: "Black-and-white print film, for B&W negatives." },
];
export const COLOR_PRINT_IDS: readonly string[] = COLOR_PRINTS;

/** What the Print section shows for an edit: the look's chain and the edit's process, resolved. */
export function printLabState(p: LabParams) {
  const s = LOOKS.find(x => x.id === p.look);
  if (!s?.sim) return null;
  const own = resolveChain(s.sim, s.simOpts);
  const now = resolveChain(s.sim, printLabOpts(p, s));
  const o = s.simOpts ?? {};
  return {
    reversal: !!now.reversal,
    negative: now.negative, print: now.print ?? "scan", bw: isBwFilm(now.negative),
    ownNegative: own.negative, ownPrint: own.print ?? "scan",
    push: p.push ?? o.push ?? 0, bleach: p.bleach ?? o.bleach ?? 0,
    flashNeg: p.flashNeg ?? o.flashNeg ?? 0, flashPrint: p.flashPrint ?? o.flashPrint ?? 0,
    printDensity: p.printDensity ?? o.printDensity ?? 0,
    trims: [p.printR ?? o.printTrims?.[0] ?? 0, p.printG ?? o.printTrims?.[1] ?? 0, p.printB ?? o.printTrims?.[2] ?? 0] as Vec3,
  };
}

const deg = Math.PI / 180;
/** Bend hue h (radians) toward `to` by up to `amt` degrees inside a soft window around `centre`. */
function bendHue(h: number, centre: number, width: number, to: number, amt: number): number {
  let d = (h / deg - centre + 540) % 360 - 180;
  const w = Math.max(0, 1 - Math.abs(d) / width);
  if (!w) return h;
  const dir = Math.sign(((to - centre + 540) % 360) - 180);
  return h + dir * amt * w * w * (3 - 2 * w) * deg;
}

/** Display-space finishing for Film looks (see Finish). Grey stays grey. */
export function applyFinish(c: Vec3, f: Finish): Vec3 {
  // OkLab-ish opponent space via simple linear-light Lab approximation
  const lin = c.map(toLinear) as Vec3;
  const l = 0.4122214708 * lin[0] + 0.5363325363 * lin[1] + 0.0514459929 * lin[2];
  const m = 0.2119034982 * lin[0] + 0.6806995451 * lin[1] + 0.1073969566 * lin[2];
  const s = 0.0883024619 * lin[0] + 0.2817188376 * lin[1] + 0.6299787005 * lin[2];
  const l_ = Math.cbrt(l), m_ = Math.cbrt(m), s_ = Math.cbrt(s);
  let L = 0.2104542553 * l_ + 0.7936177850 * m_ - 0.0040720468 * s_;
  const A = 1.9779984951 * l_ - 2.4285922050 * m_ + 0.4505937099 * s_;
  const B = 0.0259040371 * l_ + 0.7827717662 * m_ - 0.8086757660 * s_;
  let C = Math.hypot(A, B) * f.chroma, h = Math.atan2(B, A);
  // OkLab hues: green ~142°, cyan ~195°, blue ~264°
  h = bendHue(h, 142, 55, 195, f.greenBend);
  h = bendHue(h, 255, 45, 195, f.blueBend);
  // Tone: midtone contrast around L 0.55 that fades out toward black and white
  if (f.midContrast) { const w = 4 * L * (1 - L); L = L + f.midContrast * w * w * (L - 0.55); }
  // Soft toe keeps shadow detail, shoulder eases highlights
  L = L + f.toe * (1 - smooth(0, 0.35, L));
  // Shoulder: same value at the join and at white, flatter slope into white
  if (f.shoulder) { const k = 0.7; if (L > k) { const x = Math.min(1, (L - k) / (1 - k)); L = k + (1 - k) * (x + f.shoulder * 0.5 * x * x * (1 - x)); } }
  // Even out skin: pull orange-ish hues (OkLab ~30..80°) toward a warm-neutral 55°
  // and calm their chroma a touch. Greys have no hue, so they stay neutral.
  if (f.warmMid) { const d = (h / deg - 55 + 540) % 360 - 180, w = Math.max(0, 1 - Math.abs(d) / 35); h -= d * f.warmMid * w * deg; }
  if (f.chromaHi && f.chromaHi !== 1) C *= 1 + (f.chromaHi - 1) * smooth(0.04, 0.16, C);
  if (f.redBend) h = bendHue(h, 30, 40, f.redBend > 0 ? 90 : -30, Math.abs(f.redBend));
  let a = C * Math.cos(h), b = C * Math.sin(h);
  // Print tints: shadows and highlights only, nothing at mid grey
  if (f.shadowTint) { const w = 1 - smooth(0.12, 0.52, L); a += f.shadowTint[0] * w; b += f.shadowTint[1] * w; }
  if (f.highlightTint) { const w = smooth(0.62, 0.92, L); a += f.highlightTint[0] * w; b += f.highlightTint[1] * w; }
  if (f.fade) L = f.fade + (1 - f.fade) * L;
  const L2 = L + 0.3963377774 * a + 0.2158037573 * b, M2 = L - 0.1055613458 * a - 0.0638541728 * b, S2 = L - 0.0894841775 * a - 1.2914855480 * b;
  const l3 = L2 ** 3, m3 = M2 ** 3, s3 = S2 ** 3;
  const out: Vec3 = [
    4.0767416621 * l3 - 3.3077115913 * m3 + 0.2309699292 * s3,
    -1.2684380046 * l3 + 2.6097574011 * m3 - 0.3413193965 * s3,
    -0.0041960863 * l3 - 0.7034186147 * m3 + 1.7076147010 * s3,
  ];
  return out.map(v => clamp01(toSrgb(Math.max(0, v)))) as Vec3;
}

/** Bake the simulator LUT for the selected look before a long run of transform() calls. */
function prepareLook(p: LabParams) {
  const s = LOOKS.find(x => x.id === p.look);
  if (s?.sim) bakeFilmLut(s.sim, 33, printLabFor(p, s).opts);
}

/**
 * The film simulator table this edit needs, or null when it needs none. Building
 * one is the slow part of a first bake (a quarter second on a laptop, more on a
 * phone), so the colour worker builds it and hands it back with primeFilmLut.
 */
export function filmTableFor(p: LabParams): { stock: FilmStockId; opts?: FilmOptions } | null {
  const s = LOOKS.find(x => x.id === p.look);
  return s?.sim ? { stock: s.sim, opts: printLabFor(p, s).opts } : null;
}
/** Is this edit's film table already here (so a bake on this thread is quick)? */
export function filmTableReady(p: LabParams): boolean {
  const t = filmTableFor(p);
  return !t || !!peekFilmLut(t.stock, 33, t.opts);
}

// ---------- the color transform ----------
export function transform(c: Vec3, p: LabParams, custom: CustomLut | null): Vec3 {
  // Scene stage (linear light): exposure and white balance
  const ev = Math.pow(2, p.exposure) * (p.sourceGain ?? 1);
  const wb: Vec3 = [1 + 0.18 * p.temperature + 0.04 * p.tint, 1 - 0.08 * p.tint, 1 - 0.18 * p.temperature + 0.04 * p.tint];
  c = unbakePhone(c, p.unbake ?? 0);
  let lin = [toLinear(c[0]), toLinear(c[1]), toLinear(c[2])] as Vec3;
  // Display P3 sources: convert to Rec.709 light, bringing colours sRGB can't hold
  // back by desaturating toward their own luminance (hue kept) instead of clipping
  if (p.sourceGamut === "p3") lin = fitToGamut(applyMatrix(P3_TO_REC709, lin));
  const ag = p.autoGain ?? [1, 1, 1];
  lin = lin.map((v, i) => v * ev * wb[i] * ag[i]) as Vec3;
  return transformScene(lin, p, custom);
}

/**
 * The look applied to scene-linear Rec.709 light (0.18 = mid grey, values above 1
 * are highlights). This is the entry point for camera log footage: decode the log
 * curve and gamut to scene-linear Rec.709, then develop here. Returns sRGB-encoded
 * display values.
 */
/** Linear Display P3 (D65) -> linear Rec.709. */
const P3_TO_REC709 = [[1.2249401, -0.2249404, 0], [-0.0420569, 1.0420571, 0], [-0.0196376, -0.0786361, 1.0982735]];

// A LUT bake runs transformScene for every node (35,937 at 33³) with the same look:
// remember the last look found and the last scaled stock instead of redoing them each time
let lastPick: { id: string; look: Stock } | null = null;
const pickStock = (id: string): Stock => {
  if (lastPick?.id !== id) lastPick = { id, look: LOOKS.find(x => x.id === id) ?? NEUTRAL };
  return lastPick.look;
};
let lastScaled: { s: Stock; k: number; out: Stock } | null = null;
const scaledStock = (s: Stock, k: number): Stock => {
  if (lastScaled?.s !== s || lastScaled.k !== k) lastScaled = { s, k, out: scaleStock(s, k) };
  return lastScaled.out;
};

export function transformScene(lin: Vec3, p: LabParams, custom: CustomLut | null): Vec3 {
  // Grade → Film → Texture: the colourist's pre-film grade comes first, in scene light.
  // An edit without a grade of its own uses its style's (previews and thumbnails).
  const picked = pickStock(p.look);
  const grade = p.grade ?? picked.grade;
  lin = gradePre(lin, grade);
  // Film white balance: the stock sees the scene light, not the camera's correction of it
  if (p.filmBalance) {
    const st = picked === NEUTRAL ? undefined : picked;
    const m = st?.sim ? filmBalanceMatrix(p.sceneKelvin ?? DEFAULT_SCENE_K, stockBalanceK(resolveChain(st.sim, printLabFor(p, st).opts).negative), p.filmBalance) : null;
    if (m) lin = applyMatrix(m, lin).map(v => Math.max(0, v)) as Vec3;
  }
  // Development: the stock forms the image (custom LUTs develop on the neutral base first)
  const stock = scaledStock(picked, p.boldness ?? 1);
  const base = NEUTRAL;
  const devBase = develop(lin, base, p.contrast);
  const encBase = printBlack(devBase.map(toSrgb) as Vec3, base);
  let o: Vec3;
  if (picked.sim) {
    // Film stocks: the simulator output, pushed away from (boldness > default) or
    // pulled toward (boldness < default) the neutral base in display space; at the
    // default boldness the film renders exactly as simulated. Look strength then
    // mixes the result against the neutral base.
    const sim = filmDevelop(lin, picked, p.contrast, printLabFor(p, picked));
    const kb = (p.boldness ?? DEFAULT_BOLDNESS) / DEFAULT_BOLDNESS;
    const bold = sim.map((v, i) => clamp01(encBase[i] + (v - encBase[i]) * kb)) as Vec3;
    o = bold.map((v, i) => mix(encBase[i], v, p.lookStrength)) as Vec3;
  } else {
    const isBase = stock.id === base.id;
    const devStock = isBase ? devBase : develop(lin, stock, p.contrast);
    const encStock = isBase ? encBase : printBlack(devStock.map(toSrgb) as Vec3, stock);
    o = encStock.map((v, i) => mix(encBase[i], v, p.lookStrength)) as Vec3;
    if (!isBase) { const toned = toneSplit(o, stock); o = o.map((v, i) => mix(v, toned[i], p.lookStrength)) as Vec3; }
  }

  // Shadows / highlights shaping (display-referred)
  if (p.highlights || p.shadows) {
    const l = luma(o[0], o[1], o[2]);
    const shift = 0.25 * (p.highlights * smooth(0.45, 1.0, l) + p.shadows * (1 - smooth(0.0, 0.55, l)));
    o = o.map(v => clamp01(v + shift)) as Vec3;
  }

  // Imported LUT or reference match sits on top of the developed image
  if (p.look === "custom" && custom) {
    const g = sampleCustom(custom, o);
    o = o.map((v, i) => mix(v, g[i], p.lookStrength)) as Vec3;
  }

  if (p.rolloff) o = rolloffHighlights(o, p.rolloff);
  if (p.skinBright || p.skinSat || p.skinTint) o = skinAdjust(o, p.skinBright ?? 0, p.skinSat ?? 0, p.skinTint ?? 0);
  if (p.saturation !== 0) o = sat(o, 1 + p.saturation);
  // Finishing after the print: vibrance, split tone, fade, curves
  o = gradePost(o, grade);
  // Skin line last, so it acts on whatever the look made of the skin
  if (p.skinLine) o = skinLine(o.map(clamp01) as Vec3, skinSettings(p));
  return o.map(clamp01) as Vec3;
}

/**
 * Highlight roll-off, separate from contrast (which pivots around mid grey):
 * only values above the knee are reshaped, ratio-preserving so colour holds.
 * Positive: a long, gentle shoulder into white. Negative: a harder, more
 * digital approach to white.
 */
function rolloffHighlights(o: Vec3, amount: number): Vec3 {
  const l = luma(o[0], o[1], o[2]), knee = 0.55;
  if (l <= knee) return o;
  const x = (l - knee) / (1 - knee), k = amount * 3;
  const f = Math.abs(k) < 1e-3 ? x : k > 0 ? (1 - Math.exp(-k * x)) / (1 - Math.exp(-k)) : (Math.exp(-k * x) - 1) / (Math.exp(-k) - 1);
  const nl = knee + (1 - knee) * f;
  return o.map(v => v * nl / l) as Vec3;
}

/** Skin tones only (soft hue/chroma/lightness mask in CIELAB): brightness, saturation, tint. */
function skinAdjust(o: Vec3, bright: number, satAmt: number, tint: number): Vec3 {
  const [L, a, b] = srgbToLab(o);
  const C = Math.hypot(a, b);
  let h = (Math.atan2(b, a) * 180) / Math.PI; if (h < 0) h += 360;
  const dh = ((h - 52 + 540) % 360) - 180;
  const sm = (e0: number, e1: number, x: number) => { const t = clamp01((x - e0) / (e1 - e0)); return t * t * (3 - 2 * t); };
  const mask = Math.exp(-((dh / 24) ** 2)) * sm(6, 16, C) * (1 - sm(55, 75, C)) * sm(12, 28, L) * (1 - sm(88, 97, L));
  if (mask < 1e-3) return o;
  const nh = ((h - tint * 10 * mask) * Math.PI) / 180;
  const nC = C * (1 + satAmt * 0.45 * mask);
  return labToSrgb([L + bright * 8 * mask, nC * Math.cos(nh), nC * Math.sin(nh)]);
}

/** Params for a LUT meant for other footage: drops anything that belongs to this one source. */
export const lookOnly = (p: LabParams): LabParams => {
  const out: LabParams = { ...p };
  for (const k of PHOTO_KEYS) delete (out as unknown as Record<string, unknown>)[k];
  return out;
};

/** A LUT that leaves colour untouched (used to show the original). */
export function identityLut(size = 17): Float32Array {
  const out = new Float32Array(size ** 3 * 3), s = 1 / (size - 1);
  let i = 0;
  for (let b = 0; b < size; b++) for (let g = 0; g < size; g++) for (let r = 0; r < size; r++) { out[i++] = r * s; out[i++] = g * s; out[i++] = b * s; }
  return out;
}

/** Bake the full color transform into an RGB float LUT (red index fastest, .cube order). */
export function bakeLut(p: LabParams, custom: CustomLut | null, size = 33): Float32Array {
  prepareLook(p);
  const out = new Float32Array(size ** 3 * 3), s = 1 / (size - 1);
  let i = 0;
  for (let b = 0; b < size; b++) for (let g = 0; g < size; g++) for (let r = 0; r < size; r++) {
    const v = transform([r * s, g * s, b * s], p, custom);
    out[i++] = v[0]; out[i++] = v[1]; out[i++] = v[2];
  }
  return out;
}

/**
 * Headroom LUT: the same transform over a log2 shaper spanning source-linear
 * 2^-10 .. 2^8 (white = 1). The renderer adds exposure of its own before the look
 * (light leaks), which can reach far above source white; there the film's own
 * shoulder, not the edge of the regular LUT, decides what prints. Only used where
 * a pixel's exposure passes source white. Baked only when a leak is on.
 */
export const HEAD_STOPS: readonly [number, number] = [-10, 8];
const encodeOpen = (v: number) => (v <= 0.0031308 ? 12.92 * v : 1.055 * Math.pow(v, 1 / 2.4) - 0.055);
export function bakeHeadLut(p: LabParams, custom: CustomLut | null, size = 33): Float32Array {
  prepareLook(p);
  const [lo, hi] = HEAD_STOPS;
  const enc = Array.from({ length: size }, (_, i) => encodeOpen(Math.pow(2, lo + (hi - lo) * i / (size - 1))));
  const out = new Float32Array(size ** 3 * 3);
  let i = 0;
  for (let b = 0; b < size; b++) for (let g = 0; g < size; g++) for (let r = 0; r < size; r++) {
    const v = transform([enc[r], enc[g], enc[b]], p, custom);
    out[i++] = v[0]; out[i++] = v[1]; out[i++] = v[2];
  }
  return out;
}
/** Does this edit need the headroom LUT (it adds light-leak exposure)? */
export const needsHeadLut = (p: Partial<LabParams>) => !p.textureBypass && (p.leak ?? 0) > 0;

// ---------- devices: how the same file reads on different screens ----------
export interface DeviceProfile {
  id: string; name: string; frame: "none" | "phone" | "laptop" | "tv" | "paper";
  note: string;
  gamma: number;   // >1 darkens mids (viewed gamma vs. sRGB)
  black: number;   // black-level lift (0 = perfect black)
  white: number;   // peak white as fraction of full
  sat: number;     // gamut/saturation multiplier
  wb: Vec3;        // white-point tint multiplier
}

export const DEVICES: DeviceProfile[] = [
  { id: "screen", name: "This screen", frame: "none", note: "No emulation.", gamma: 1, black: 0, white: 1, sat: 1, wb: [1, 1, 1] },
  { id: "iphone", name: "iPhone (OLED)", frame: "phone", note: "Color-managed, deep blacks, slightly warm with True Tone on.", gamma: 1, black: 0, white: 1, sat: 1.02, wb: [1.0, 0.99, 0.95] },
  { id: "android-vivid", name: "Android, Vivid mode", frame: "phone", note: "Unmanaged wide gamut stretches sRGB: oversaturated, cool white.", gamma: 1.02, black: 0, white: 1, sat: 1.28, wb: [0.96, 0.99, 1.05] },
  { id: "android-lcd", name: "Budget Android (LCD)", frame: "phone", note: "Lifted blacks, flatter mids, cool white.", gamma: 0.9, black: 0.05, white: 0.95, sat: 0.92, wb: [0.95, 0.99, 1.06] },
  { id: "macbook", name: "MacBook (P3)", frame: "laptop", note: "Close to reference. Bright and color-managed.", gamma: 1, black: 0.01, white: 1, sat: 1.0, wb: [1, 1, 1] },
  { id: "windows", name: "Windows laptop (TN)", frame: "laptop", note: "Washed blacks, weak color, blue-ish white.", gamma: 0.88, black: 0.07, white: 0.93, sat: 0.82, wb: [0.95, 0.98, 1.07] },
  { id: "tv", name: "TV, dim room (BT.1886)", frame: "tv", note: "Gamma 2.4 viewing: darker midtones and richer shadows.", gamma: 1.09, black: 0, white: 1, sat: 1.04, wb: [1, 1, 1] },
  { id: "night", name: "Night Shift / eye comfort", frame: "phone", note: "Warm screen filter many people browse with at night.", gamma: 1, black: 0, white: 0.95, sat: 0.95, wb: [1.0, 0.86, 0.62] },
  { id: "print", name: "Matte print", frame: "paper", note: "Paper white and ink black: compressed contrast, softer color.", gamma: 1.05, black: 0.09, white: 0.93, sat: 0.86, wb: [1.0, 0.99, 0.96] },
];

// ---------- crop ----------
export const ASPECTS: { id: string; name: string; ratio: number | null }[] = [
  { id: "original", name: "Original", ratio: null },
  { id: "1:1", name: "1:1", ratio: 1 },
  { id: "4:5", name: "4:5", ratio: 4 / 5 },
  { id: "3:2", name: "3:2", ratio: 3 / 2 },
  { id: "4:3", name: "4:3", ratio: 4 / 3 },
  { id: "9:16", name: "9:16", ratio: 9 / 16 },
  { id: "16:9", name: "16:9", ratio: 16 / 9 },
  { id: "2.39:1", name: "2.39:1", ratio: 2.39 },
];

/**
 * The crop rectangle (UV of the source) for a photo's framing: the aspect's
 * largest centred rectangle, zoomed in by cropZoom and moved to (cropX, cropY),
 * kept inside the picture. With no framing set it equals the centred crop.
 */
export function cropRect(p: Partial<Pick<LabParams, (typeof FRAMING_KEYS)[number]>>, w: number, h: number): [number, number, number, number] {
  let ratio = ASPECTS.find(a => a.id === p.aspect)?.ratio ?? null;
  if (ratio && p.cropTurn) ratio = 1 / ratio;
  const src = w / Math.max(h, 1);
  let cw = 1, ch = 1;
  if (ratio) { if (src > ratio) cw = ratio / src; else ch = src / ratio; }
  const z = Math.min(8, Math.max(1, p.cropZoom ?? 1));
  cw /= z; ch /= z;
  const cx = Math.min(1 - cw / 2, Math.max(cw / 2, p.cropX ?? 0.5));
  const cy = Math.min(1 - ch / 2, Math.max(ch / 2, p.cropY ?? 0.5));
  return [cx - cw / 2, cy - ch / 2, cw, ch];
}

/** Renderer orientation: [angle (radians), flip x (±1), flip y (±1)], or undefined when upright. */
export function orientFor(p: Partial<Pick<LabParams, "straighten" | "flipH" | "flipV">>): [number, number, number] | undefined {
  const a = ((p.straighten ?? 0) * Math.PI) / 180;
  if (!a && !p.flipH && !p.flipV) return undefined;
  return [a, p.flipH ? -1 : 1, p.flipV ? -1 : 1];
}

// ---------- exporters ----------
export function writeCube(lut: Float32Array, size: number, title: string): string {
  const lines = [`TITLE "${title.replace(/"/g, "'")}"`, "# Made in Kinora Lab", `LUT_3D_SIZE ${size}`, "DOMAIN_MIN 0.0 0.0 0.0", "DOMAIN_MAX 1.0 1.0 1.0"];
  for (let i = 0; i < lut.length; i += 3) lines.push(`${lut[i].toFixed(6)} ${lut[i + 1].toFixed(6)} ${lut[i + 2].toFixed(6)}`);
  return lines.join("\n") + "\n";
}

/** Autodesk .3dl: 10-bit input shaper, 12-bit output, 17 points, blue varies fastest. */
export function write3dl(p: LabParams, custom: CustomLut | null): string {
  prepareLook(p);
  const n = 17, s = 1 / (n - 1);
  const lines = ["# Made in Kinora Lab", Array.from({ length: n }, (_, i) => Math.round(i * 1023 / (n - 1))).join(" ")];
  for (let r = 0; r < n; r++) for (let g = 0; g < n; g++) for (let b = 0; b < n; b++) {
    const v = transform([r * s, g * s, b * s], p, custom);
    lines.push(v.map(x => Math.round(clamp01(x) * 4095)).join(" "));
  }
  return lines.join("\n") + "\n";
}

/** Level-8 HALD CLUT (512×512): the identity image run through the transform. */
export function haldClut(p: LabParams, custom: CustomLut | null): ImageData {
  prepareLook(p);
  const level = 8, cube = level * level, size = level * level * level; // 64 steps per channel, 512px
  const img = new ImageData(size, size);
  let i = 0;
  for (let b = 0; b < cube; b++) for (let g = 0; g < cube; g++) for (let r = 0; r < cube; r++) {
    const v = transform([r / (cube - 1), g / (cube - 1), b / (cube - 1)], p, custom);
    img.data[i++] = v[0] * 255 + 0.5; img.data[i++] = v[1] * 255 + 0.5; img.data[i++] = v[2] * 255 + 0.5; img.data[i++] = 255;
  }
  return img;
}

export interface ExportTarget {
  id: "cube" | "cube65" | "3dl" | "xmp" | "hald" | "photo" | "video";
  label: string; ext: string; apps: string;
}

export const EXPORT_TARGETS: ExportTarget[] = [
  { id: "cube", label: "Cube LUT (33)", ext: "cube", apps: "DaVinci Resolve, Premiere Pro, After Effects, Final Cut Pro, CapCut, LumaFusion, VN, Photoshop, Affinity, OBS" },
  { id: "cube65", label: "Cube LUT (65, mastering)", ext: "cube", apps: "Resolve and Premiere finishing, where the extra precision shows" },
  { id: "3dl", label: "3DL LUT", ext: "3dl", apps: "Nuke, Flame, Lustre, Baselight" },
  { id: "xmp", label: "Lightroom profile (.xmp)", ext: "xmp", apps: "Lightroom Classic, Lightroom on desktop and phone, Camera Raw, Photoshop" },
  { id: "hald", label: "HALD CLUT image", ext: "png", apps: "darktable, RawTherapee, GIMP / G'MIC, ImageMagick, Affinity" },
  { id: "photo", label: "Finished photo (JPEG)", ext: "jpg", apps: "Instagram, TikTok, messages: includes grain, halation and crop" },
  { id: "video", label: "Finished video", ext: "mp4", apps: "Instagram Reels, TikTok, YouTube Shorts: graded, with grain, halation, crop and audio" },
];
