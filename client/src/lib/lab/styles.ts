/**
 * Kinora Style Library: creative looks built as recipes.
 *
 * A style is a film or digital base look, plus a colourist's grade (wheels,
 * tone, HSL, split tone, fade, curves; see grade.ts), plus texture and camera
 * body settings. Picking a style applies the whole recipe; every part of it
 * stays editable afterwards, like a camera body. The grade is baked into the
 * same LUT as the film, so LUT and log exports carry the style's colour.
 *
 * Names are Kinora's own and describe colour, light and era. Regional styles
 * describe colour habits only. A few looks carry a Japanese name too (nameJa),
 * and seasonal ones a season: they're featured in season and stay in the
 * library all year.
 *
 * The deliberately extreme styles (Cross Process, Day for Night, Music Video
 * Neon, Neon Night, Infrared Glow) bring a modest skin Protect (see skin.ts):
 * faces keep some of their own colour while everything else stays as styled.
 */
import type { Grade, Wheel, Pt } from "./grade";
import type { Finish, LabParams } from "./pipeline";
import type { FilmOptions } from "./filmsim/sim";

export const STYLE_FAMILIES = ["Film", "Cinema", "Cine Print", "Digital eras", "Photo genres", "Creator", "Regional", "Light & time", "Art & print"] as const;
export type StyleFamily = typeof STYLE_FAMILIES[number];

/** A seasonal look: when it's in season (local months, 1–12). It stays in the library all year. */
export interface Season { label: "Spring" | "Summer" | "Autumn" | "Winter"; ja: string; months: number[] }
export const SPRING: Season = { label: "Spring", ja: "春", months: [3, 4, 5] };

export interface StyleRecipe {
  id: string; name: string; family: StyleFamily; note: string;
  /** The look's Japanese name, shown alongside (the name itself stays ASCII for LUT files). */
  nameJa?: string;
  /** Seasonal looks are featured in season (the Seasonal chip). */
  season?: Season;
  /** The look the style develops on. */
  base: string;
  grade: Grade;
  /** Texture and body settings the style brings. */
  preset?: Partial<LabParams>;
  /** Print Lab recipe (film-based styles): negative, print and processing the style develops with. */
  film?: FilmOptions;
  /** Display finish for a Print Lab recipe (the base look's finish is dropped when the negative or print changes). */
  finish?: Finish;
}

/** A wheel push: hue in degrees (red 0, yellow 60, green 120, cyan 180, blue 240, magenta 300), amount 0..1, master -1..1. */
const w = (hue: number, r: number, m = 0): Wheel => ({ x: r * Math.sin((hue * Math.PI) / 180), y: r * Math.cos((hue * Math.PI) / 180), m });
const hs = (h: number, s = 1, l = 1) => ({ h, s, l });
const c = (...p: Pt[]) => p;

const S = (id: string, name: string, family: StyleFamily, base: string, note: string, grade: Grade, preset?: Partial<LabParams>): StyleRecipe =>
  ({ id: `style-${id}`, name, family, base, note, grade, preset });
/** A cine-print recipe: a Print Lab negative + print + process, then a light grade and texture. */
const P = (id: string, name: string, base: string, note: string, film: FilmOptions, grade: Grade, preset?: Partial<LabParams>): StyleRecipe =>
  ({ id: `style-${id}`, name, family: "Cinema", base, note, film, grade, preset });

/** A Print Lab recipe in any family: negative + print + process, a grade and texture. */
const PF = (id: string, name: string, family: StyleFamily, base: string, note: string, film: FilmOptions, grade: Grade, preset?: Partial<LabParams>, extra: Partial<StyleRecipe> = {}): StyleRecipe =>
  ({ id: `style-${id}`, name, family, base, note, film, grade, preset, ...extra });

/**
 * Kinora Cine Print: a camera negative through a projection print and a lab
 * process, set entirely in Print Lab (no grade on top), so the whole recipe
 * shows up, editable, in Develop's Print section. Timing is the printer lights:
 * "printed light/dark" is the print density in points (1 point = 1/12 stop),
 * "warm/cool/green/magenta" the red, green and blue light trims. The same
 * recipes make the Kinora Cine Print LUT pack (scripts/packs/make-packs.ts).
 */
const NEG = { day: ["film-250d", "kodak5207"], night: ["film-500t", "kodak5219"], fine: ["film-50d", "kodak5203"], seventies: ["film-5247", "kodak5247ii"],
  eighties: ["film-5248", "kodakExr5248"], tungsten: ["film-200t", "kodak5213"] } as const;
const PRINT = { standard: "kodak2383", premium: "kodak2393", soft: "fuji3513di" } as const;
/** Printer-light timing: density points (+ darker) and red / green / blue trims. */
const TIME = { normal: {}, light: { printDensity: -3 }, dark: { printDensity: 3 }, warm: { printTrims: [-2, 0, 2] }, cool: { printTrims: [2, 0, -2] },
  green: { printTrims: [0, -2, 0] }, magenta: { printTrims: [0, 2, 0] }, warmLight: { printDensity: -3, printTrims: [-2, 0, 2] },
  warmDark: { printDensity: 3, printTrims: [-2, 0, 2] }, coolLight: { printDensity: -3, printTrims: [2, 0, -2] }, coolDark: { printDensity: 3, printTrims: [2, 0, -2] } } as const;
const CP = (code: string, name: string, neg: keyof typeof NEG, print: keyof typeof PRINT, time: keyof typeof TIME, note: string, process: FilmOptions = {}): StyleRecipe =>
  ({ id: `style-cp-${code}`, name: `CP-${code} ${name}`, family: "Cine Print", base: NEG[neg][0], note, grade: {},
    film: { negative: NEG[neg][1], print: PRINT[print], ...(TIME[time] as FilmOptions), ...process } });

const CINE_PRINT: StyleRecipe[] = [
  CP("01", "Day Negative · Standard Print · Normal", "day", "standard", "normal", "The reference: daylight cine negative on the standard release print, normal process, neutral timing. Dense blacks, warm-neutral highlights, clean skin."),
  CP("02", "Day Negative · Premium Print · Printed Dark", "day", "premium", "dark", "Daylight negative on the premium print, printed five points dark: deeper mid-tones, richer colour, a moodier day.", { printDensity: 5 }),
  CP("03", "Day Negative · Soft Print · Printed Cool & Light", "day", "soft", "coolLight", "Daylight negative on the soft print, printed two points cool and three points light: airy, gentle contrast, clean cool whites."),
  CP("04", "Night Negative · Standard Print · Printed Cool", "night", "standard", "cool", "Fast tungsten negative on the standard print, two points cool: blue-leaning night shadows, deep blacks, lamps still glow."),
  CP("05", "Night Negative · Premium Print · Printed Green", "night", "premium", "green", "Fast tungsten negative on the premium print with two points less green light: a green-cyan night like fluorescent and mercury street light."),
  CP("06", "Night Negative · Soft Print · Printed Magenta", "night", "soft", "magenta", "Fast tungsten negative on the soft print with two points more green light: a rosy-magenta dusk, soft contrast."),
  CP("07", "Fine-Grain Negative · Standard Print · Printed Light", "fine", "standard", "light", "Slow fine-grain daylight negative on the standard print, three points light: bright, open and clean."),
  CP("08", "Fine-Grain Negative · Premium Print · Printed Warm & Light", "fine", "premium", "warmLight", "Fine-grain negative on the premium print, two points warm and three light: sunny, golden and bright."),
  CP("09", "Fine-Grain Negative · Soft Print · Printed Warm & Dark", "fine", "soft", "warmDark", "Fine-grain negative on the soft print, two points warm and three dark: amber, low-key and gentle."),
  CP("10", "Seventies Negative · Standard Print · Printed Cool & Dark", "seventies", "standard", "coolDark", "A 1970s-era cine negative on the standard print, cool and dark: dense steel-blue shadows, strong reds."),
  CP("11", "Seventies Negative · Premium Print · Printed Warm", "seventies", "premium", "warm", "A 1970s-era cine negative on the premium print, two points warm: golden, saturated period colour."),
  CP("12", "Seventies Negative · Soft Print · Printed Cool", "seventies", "soft", "cool", "A 1970s-era cine negative on the soft print, two points cool: soft, cool, faded period colour."),
  CP("13", "Seventies Negative · Premium Print · Push +1, Printed Light", "seventies", "premium", "light", "The 1970s negative pushed a stop (thinner shadows, more contrast), printed three points light: hard, bright and punchy.", { push: 1 }),
  CP("14", "Fine-Grain Negative · Soft Print · Pull −1, Printed Warm", "fine", "soft", "warm", "Fine-grain negative pulled a stop on the soft print, two points warm: the lowest contrast here, open shadows, warm and gentle.", { push: -1 }),
  CP("15", "Night Negative · Standard Print · Bleach Bypass 50%, Printed Light", "night", "standard", "light", "Half bleach bypass: silver left in the print veils the colour and deepens the blacks; printed light to keep mid-tones open.", { bleach: 0.5 }),
  CP("16", "Night Negative · Standard Print · Flashed Print", "night", "standard", "normal", "Fast tungsten negative on a pre-flashed standard print: the brightest whites veiled and calmed, colour otherwise as normal.", { flashPrint: 1 }),
  CP("17", "Night Negative · Standard Print · Push +2, Printed Warm", "night", "standard", "warm", "Fast tungsten negative pushed two stops, printed two points warm: hard contrast, thin shadows, amber street-light nights.", { push: 2 }),
  CP("18", "Eighties Negative · Soft Print · Bleach Bypass 100%", "eighties", "soft", "normal", "A 1980s cine negative on the soft print with full bleach bypass: silver left in the print deepens the blacks, hardens contrast and quietens the colour.", { bleach: 1 }),
  CP("19", "Tungsten Negative · Standard Print · Flashed Negative, Printed Cool", "tungsten", "standard", "cool", "Mid-speed tungsten negative pre-flashed (lifted, softer shadows), printed two points cool: misty, cool interiors.", { flashNeg: 1 }),
];

/**
 * The Kinora Cine Print LUT pack, in order: the nineteen Print Lab recipes
 * above, then the cine-print styles and Neon Drugstore (CP-20 to CP-24).
 */
export const CINE_PRINT_PACK: { code: string; id: string }[] = [
  ...CINE_PRINT.map(r => ({ code: r.name.slice(0, 5), id: r.id })),
  ...["sunlit-print", "window-cine", "faded-summer", "tungsten-print", "neon-drugstore"].map((id, i) => ({ code: `CP-${20 + i}`, id: `style-${id}` })),
];

export const STYLE_RECIPES: StyleRecipe[] = [
  // ---------------------------------------------------------------- Film
  S("expired", "Expired Stock", "Film", "film-g200", "Film long past its date: lifted magenta shadows, yellowed highlights, faded colour and blotchy grain.",
    { lift: w(310, 0.45, 0.1), gain: w(65, 0.4), cdlSat: 0.78, fade: 0.5, contrast: -0.15 },
    { grain: 0.55, grainSize: 1.3, mottle: 0.35, fog: 0.2 }),
  S("cross", "Cross Process", "Film", "film-e100", "Slide film developed as a negative: acid yellow-green highlights, cyan shadows, hard contrast.",
    { lift: w(200, 0.24), gain: w(72, 0.18), contrast: 0.38, cdlSat: 1.15, hsl: { red: hs(-8, 1.2), blue: hs(-20, 1.05) } },
    { grain: 0.35, grainSize: 1.1, skinProtect: 0.35 }),
  S("pushed", "Pushed Two Stops", "Film", "film-p800", "Fast colour film pushed in the developer: hard blacks, coarse grain, cool shadows and hot skin.",
    { lift: w(170, 0.25), gain: w(25, 0.2), contrast: 0.55, blacks: -0.3, cdlSat: 1.1 },
    { grain: 0.7, grainSize: 1.45, halation: 0.3 }),
  S("tungsten-glow", "Tungsten Glow", "Film", "film-500t", "Night film around bright lamps: wide red halos, warm practicals and cool, deep shadows.",
    { lift: w(225, 0.3), gain: w(28, 0.22, -0.15), gamma: w(210, 0.08), contrast: 0.15 },
    { grain: 0.4, grainSize: 1.2, halation: 0.85, halationRadius: 0.85, bloom: 0.3 }),
  S("instant-fade", "Instant Fade", "Film", "film-inst", "An instant print left in the sun: creamy faded highlights, minty shadows, colour drained to pastel.",
    { fade: 0.4, whites: 0.25, cdlSat: 0.72, contrast: -0.2, splitHighlightHue: 50, splitHighlight: 0.6, splitShadowHue: 170, splitShadow: 0.6 },
    { grain: 0.15, glow: 0.3, lensFalloff: 0.3 }),
  S("silver-gelatin", "Silver Gelatin", "Film", "film-m250", "A fine black-and-white darkroom print: full tonal range, neutral-cool silver and fine grain.",
    { contrast: -0.08, fade: 0.06, splitShadowHue: 215, splitShadow: 0.45, splitHighlightHue: 200, splitHighlight: 0.2 },
    { grain: 0.25, grainSize: 0.9, halation: 0 }),
  S("mono-grit", "Pushed Mono Grit", "Film", "film-m400", "Black-and-white pushed hard: blacks crushed, whites hot, big grain. High-contrast silver.",
    { contrast: 0.65, blacks: -0.45, whites: 0.25 },
    { grain: 0.85, grainSize: 1.6, vignette: 0.3 }),
  S("postcard", "Postcard Slide", "Film", "film-v50", "A punchy slide-film postcard: deep saturated blue skies, clean whites, rich greens.",
    { cdlSat: 1.15, contrast: 0.2, whites: 0.1, gain: w(200, 0.06), hsl: { blue: hs(-15, 1.2, 0.9), cyan: hs(-5, 1.25, 0.92), green: hs(-6, 1.2) }, skinSafe: true, vibrance: 0.12 },
    { grain: 0.08, vignette: 0.2 }),
  S("scan-pastel", "Overexposed Scan", "Film", "film-h400", "Colour negative shot a stop over and scanned light: airy, minty, soft pastel colour.",
    { whites: 0.35, contrast: -0.35, gain: w(105, 0.3), cdlSat: 0.92, hsl: { green: hs(10, 0.9, 1.1) } },
    { grain: 0.2, grainSize: 0.95 }),
  S("seventies", "Seventies Print", "Film", "film-5247", "A faded 1970s print: lifted warm blacks, low contrast, browned colour and golden highlights.",
    { fade: 0.5, contrast: -0.25, gain: w(50, 0.32), lift: w(25, 0.22), cdlSat: 0.7, hsl: { blue: hs(-20, 0.6), green: hs(-25, 0.75) } },
    { grain: 0.4, grainSize: 1.2, halation: 0.3 }),
  S("neon-drugstore", "Neon Drugstore", "Film", "film-p800", "Fast colour negative shot under city-night signs and scanned: deep clean blacks, hot red-orange signs with tight red halos, cream highlights, teal-leaning blues and quiet greens, and an end-of-roll edge burn from the bottom. Set Light leak to 0 for the clean version.",
    { contrast: 0.15, whites: 0.3, cdlSat: 1.25, lift: w(245, 0.1), gamma: w(160, 0.1), splitHighlightHue: 72, splitHighlight: 0.8, skinSafe: true,
      hsl: { red: hs(-6, 1.6), yellow: hs(-12, 1.15), green: hs(35, 0.55), blue: hs(-35, 0.7), magenta: hs(-12, 0.6) },
      curves: { master: c([0, 0], [0.05, 0.004], [0.3, 0.28], [1, 1]) } },
    { grain: 0.5, grainSize: 1.6, softness: 0.2, halation: 0.75, halationRadius: 0.35, halationHue: 0.25, skinProtect: 0.25,
      leak: 0.9, leakType: "burn", leakEdge: "bottom", leakSize: 0.45, leakPos: 0.3 }),

  // ---------------------------------------------------------------- Cinema
  S("teal-orange", "Teal & Orange", "Cinema", "kinora-k1", "The big-screen blockbuster grade, kept tasteful: teal shadows and backgrounds, warm skin and highlights.",
    { lift: w(190, 0.42), gamma: w(195, 0.12, 0.08), gain: w(35, 0.26), contrast: 0.22, hsl: { green: hs(30, 0.65), blue: hs(-15, 0.85), yellow: hs(-10, 1.1) }, skinSafe: true },
    { grain: 0.2, halation: 0.25 }),
  S("bleach", "Bleach Bypass", "Cinema", "kinora-k1", "Silver left in the print: drained colour, hard metallic contrast, gritty blacks.",
    { cdlSat: 0.4, contrast: 0.6, blacks: -0.25, whites: 0.15, gain: w(200, 0.05) },
    { grain: 0.45, grainSize: 1.2, halation: 0.1 }),
  S("day-night", "Day for Night", "Cinema", "kinora-k1", "Daylight shot dark and blue to play as moonlight: deep navy, low colour, bright skies held down.",
    { gain: w(225, 0.45, -0.5), gamma: w(220, 0.25, -0.3), lift: w(230, 0.15), cdlSat: 0.5, contrast: 0.2 },
    { grain: 0.3, halation: 0.15, skinProtect: 0.4 }),
  S("two-strip", "Two-Strip Colour", "Cinema", "film-5250", "Early two-colour process: only red-orange and blue-green, no true yellows or blues, warm skin.",
    { cdlSat: 1.05, contrast: 0.15, hsl: { yellow: hs(-28, 0.9), green: hs(55, 0.75), blue: hs(-50, 0.8), magenta: hs(45, 0.8), cyan: hs(0, 1.1) },
      curves: { hueHue: c([0, 0.5], [0.12, 0.42], [0.33, 0.62], [0.5, 0.5], [0.66, 0.38], [0.85, 0.6]) } },
    { grain: 0.35, halation: 0.3 }),
  S("three-strip", "Dye Transfer", "Cinema", "film-5250", "Classic dye-transfer Technicolor-era richness: saturated primaries, ruby reds, deep blue sky, rosy skin.",
    { cdlSat: 1.4, contrast: 0.32, lift: w(200, 0.08), gamma: w(10, 0.08), hsl: { red: hs(-4, 1.3, 0.92), blue: hs(-10, 1.3, 0.85), green: hs(-12, 1.25), yellow: hs(-6, 1.2) } },
    { grain: 0.25, halation: 0.35 }),
  S("noir", "Noir", "Cinema", "mono", "Hard-lit black and white: deep inky blacks, bright pools of light, heavy vignette.",
    { contrast: 0.55, blacks: -0.45, whites: 0.1 },
    { grain: 0.4, grainSize: 1.2, vignette: 0.55, halation: 0.15 }),
  S("lurid", "Lurid Primaries", "Cinema", "film-5247", "Seventies horror colour: blood reds, electric blues and violets, purple shadows, saturated to the edge.",
    { lift: w(280, 0.3), cdlSat: 1.3, contrast: 0.38, hsl: { red: hs(-6, 1.55, 0.9), blue: hs(18, 1.5), magenta: hs(0, 1.5), green: hs(10, 1.3) } },
    { grain: 0.35, halation: 0.4 }),
  S("epic", "Golden Epic", "Cinema", "film-5248", "A sweeping period epic: honeyed light, amber mids, dusty teal skies and warm, sun-baked colour.",
    { gain: w(45, 0.32), gamma: w(40, 0.16), lift: w(20, 0.08), contrast: 0.25, hsl: { blue: hs(-18, 0.65), green: hs(-28, 0.75) } },
    { grain: 0.25, halation: 0.35 }),
  S("indie", "Muted Indie", "Cinema", "film-e500", "Quiet indie drama: low colour, soft lifted blacks, a faint green-grey cast.",
    { cdlSat: 0.55, fade: 0.3, contrast: -0.12, lift: w(90, 0.3), gain: w(50, 0.08, -0.25) },
    { grain: 0.35, grainSize: 1.1 }),
  S("music-neon", "Music Video Neon", "Cinema", "neutral", "Saturated club colour: magenta shadows, cyan highlights, glowing lights.",
    { lift: w(295, 0.22), gain: w(180, 0.28), cdlSat: 1.35, contrast: 0.3, hsl: { red: hs(-8, 1.3), blue: hs(28, 1.3) }, skinSafe: true },
    { bloom: 0.35, halation: 0.3, glow: 0.2, grain: 0.15, skinProtect: 0.65 }),
  S("nordic-noir", "Nordic Noir", "Cinema", "film-e500", "A cold crime drama: blue-grey steel, drained greens, hard dark tones and no warmth anywhere.",
    { gain: w(190, 0.25, -0.2), gamma: w(195, 0.18), lift: w(190, 0.15), cdlSat: 0.45, contrast: 0.35, blacks: -0.25, hsl: { red: hs(0, 0.7) } },
    { grain: 0.3, vignette: 0.3 }),
  S("green-melancholy", "Green Melancholy", "Cinema", "film-5293", "Late-90s urban melancholy: sickly green mids, yellowed light, deep shadows and dense, crushed blacks.",
    { gamma: w(115, 0.3), gain: w(75, 0.18), lift: w(150, 0.2), cdlSat: 0.8, contrast: 0.35, blacks: -0.2, hsl: { blue: hs(-30, 0.6) } },
    { grain: 0.45, grainSize: 1.2, halation: 0.2 }),

  // Cine-print recipes (Print Lab): each names its negative, print and processing,
  // so all of it shows up, editable, in the Print section.
  P("sunlit-print", "Sunlit Release Print", "film-250d", "Daylight negative on a standard release print, printed four points light: vivid cyan sky, true reds, creamy whites that hold, and warm, even skin from deep to fair.",
    { printDensity: -4 },
    { cdlSat: 1.12, hsl: { blue: hs(-40, 0.85, 1.3), cyan: hs(-12, 1.15, 1.15), red: hs(0, 1.1) }, skinSafe: true, splitHighlightHue: 60, splitHighlight: 0.25, splitShadowHue: 25, splitShadow: 0.25 },
    { grain: 0.22, halation: 0.25, skinLine: 0.6, skinWarmth: -0.6 }),
  P("window-cine", "Window Light Cine", "film-250d", "Soft daylight cinema: daylight negative pulled a stop on a soft print, warm walls and skin, quiet teal accents and a long, gentle roll-off into bright windows.",
    { print: "fuji3513di", push: -1, printDensity: -1 },
    { gain: w(58, 0.3), gamma: w(60, 0.05), whites: 0.6, hsl: { cyan: hs(0, 1.25), green: hs(25, 0.85), blue: hs(-15, 0.9) }, skinSafe: true,
      curves: { master: c([0, 0], [0.5, 0.5], [0.85, 0.9], [1, 1]) } },
    { grain: 0.18, halation: 0.2, rolloff: 0.3, skinLine: 0.8, skinWarmth: -0.9 }),
  P("faded-summer", "Faded Summer Print", "film-250d", "Gentle vintage: a pulled, pre-flashed negative and a lightly flashed print. Lifted clean shadows, soft teal sky, natural greens and slightly faded warm highlights.",
    { push: -1, flashNeg: 0.9, flashPrint: 0.25, printDensity: -2 },
    { gain: w(50, 0.14), lift: w(160, 0.12), hsl: { blue: hs(-22, 0.8, 1.15), cyan: hs(0, 0.95, 1.05), green: hs(-6, 1.4, 1.05), yellow: hs(0, 1.15) }, skinSafe: true,
      fade: 0.16, whites: 0.5, vibrance: 0.3, splitHighlightHue: 25, splitHighlight: 0.2 },
    { grain: 0.25, halation: 0.15, rolloff: 0.3, skinLine: 0.8, skinWarmth: -1 }),
  P("tungsten-print", "Tungsten Night Print", "film-500t", "Fast tungsten negative pushed a stop and printed on a premium print: warm, natural skin under street light, red and cyan lights, deep blacks that keep their detail.",
    { print: "kodak2393", push: 1, flashNeg: 0.8, printDensity: 3 },
    { gain: w(52, 0.18), lift: w(195, 0.12), contrast: 0.2,
      hsl: { blue: hs(-22, 1.25, 1.1), cyan: hs(0, 1.25, 1.1), green: hs(0, 0.85), yellow: hs(0, 0.9), magenta: hs(-10, 0.8), red: hs(8, 1.1) }, skinSafe: true },
    { grain: 0.35, grainSize: 1.15, halation: 0.5, halationRadius: 0.55, skinLine: 0.8, skinWarmth: -0.6 }),
  PF("tokyo-night-print", "Tokyo Night Print", "Cinema", "film-500t", "Neon city at night, tungsten-balanced: a fast tungsten negative on the standard print, printed cool, a touch magenta and a point light, so warm practicals read white while signs split into cyan and magenta. Deep blacks that keep their detail.",
    { negative: "kodak5219", print: "kodak2383", printDensity: -1, printTrims: [2, 1.5, -1] },
    { lift: w(192, 0.18), gamma: w(25, 0.05), gain: w(320, 0.2), contrast: 0.08, cdlSat: 1.1, splitHighlightHue: 320, splitHighlight: 0.5, splitShadowHue: 195, splitShadow: 0.3,
      hsl: { magenta: hs(0, 1.45), blue: hs(-12, 1.25, 1.05), cyan: hs(0, 1.3), green: hs(30, 0.8), yellow: hs(-8, 0.7), red: hs(-14, 1.05) }, skinSafe: true,
      curves: { master: c([0, 0], [0.06, 0.045], [0.25, 0.235], [1, 1]) } },
    { grain: 0.3, grainSize: 1.1, halation: 0.45, halationRadius: 0.5, halationHue: 0.1, bloom: 0.25, skinProtect: 0.3, skinLine: 0.6, skinDeep: 0.7 }),

  // ---------------------------------------------------------------- Cine Print
  ...CINE_PRINT,

  // ---------------------------------------------------------------- Digital eras
  S("ccd", "CCD Compact", "Digital eras", "dig-ccd", "A 2000s pocket CCD: saturated, crisp, cyan-white highlights clipping hard, a little noise.",
    { gain: w(195, 0.2), cdlSat: 1.25, contrast: 0.25 },
    { grain: 0, halation: 0, noise: 0.35, smear: 0.25, cornerSoft: 0.25 }),
  S("digicam", "Early Digicam", "Digital eras", "dig-early", "A first-generation digital camera: cool, washed colour, soft lens, blue noise and fringes.",
    { gain: w(215, 0.28), lift: w(220, 0.08), cdlSat: 0.85, contrast: 0.15, whites: 0.2 },
    { grain: 0, halation: 0, noise: 0.55, softness: 0.3, aberration: 0.35 }),
  S("dv", "DV Camcorder", "Digital eras", "neutral", "Early-2000s DV tape: oversharpened edges, hot reds, clipped whites, a little colour fringing.",
    { gain: w(90, 0.14), lift: w(220, 0.12), cdlSat: 1.2, whites: 0.25, contrast: 0.3, hsl: { red: hs(0, 1.4) } },
    { grain: 0, noise: 0.3, acutance: 0.6, aberration: 0.35, softness: 0.15 }),
  S("vhs", "VHS Tape", "Digital eras", "neutral", "A home VHS tape: soft, smeared colour, lifted blacks, bleeding reds and colour fringes.",
    { cdlSat: 0.6, fade: 0.35, lift: w(245, 0.42), gain: w(65, 0.16), hsl: { red: hs(-6, 1.5, 0.92), blue: hs(0, 0.7) }, contrast: -0.05 },
    { grain: 0, noise: 0.4, softness: 0.6, aberration: 0.45, chromaBleed: 0.65, bloom: 0.25, weave: 0.3, mottle: 0.15 }),
  S("hi8", "Hi8 Home Video", "Digital eras", "neutral", "Nineties Hi8 home video: warm, magenta-leaning, soft and noisy, dark corners.",
    { gain: w(20, 0.25, -0.1), lift: w(310, 0.14), fade: 0.15, cdlSat: 1.1, contrast: 0.2 },
    { grain: 0, noise: 0.5, softness: 0.45, aberration: 0.3, chromaBleed: 0.35, lensFalloff: 0.35 }),
  S("webcam", "Webcam", "Digital eras", "dig-early", "A cheap webcam under office light: greenish, flat, blown windows and heavy noise.",
    { gain: w(115, 0.26), lift: w(140, 0.15), cdlSat: 0.7, contrast: -0.15, whites: 0.1 },
    { grain: 0, noise: 0.75, softness: 0.4 }),
  S("y2k-flash", "Y2K Flash", "Digital eras", "dig-ccd", "Point-and-shoot flash at a 2000s party: bright cool subject, dark background, saturated, date in the corner.",
    { lift: w(260, 0.14), gain: w(300, 0.06), contrast: 0.5, blacks: -0.4, cdlSat: 1.15 },
    { grain: 0, flash: 0.75, noise: 0.25, smear: 0.2, dateStamp: true, dateCorner: "br" }),
  S("dslr", "DSLR Era", "Digital eras", "neutral", "Early-2010s DSLR colour: punchy, slightly warm, crisp, rich blue skies and lush greens.",
    { cdlSat: 1.45, contrast: 0.4, gain: w(15, 0.15), hsl: { green: hs(-12, 1.15), blue: hs(0, 1.15) } },
    { grain: 0, acutance: 0.3 }),
  S("app-2012", "Retro Phone Filter", "Digital eras", "neutral", "The early phone-app filter: faded, warm highlights, teal shadows, heavy vignette.",
    { fade: 0.45, splitHighlightHue: 50, splitHighlight: 1, splitShadowHue: 175, splitShadow: 1, cdlSat: 0.85, contrast: 0.5, gain: w(45, 0.12) },
    { grain: 0.1, vignette: 0.6 }),

  // ---------------------------------------------------------------- Photo genres
  S("editorial", "Editorial", "Photo genres", "film-160c", "Fashion editorial: crisp contrast, clean cool whites, quiet greens and yellows, skin kept true.",
    { contrast: 0.45, blacks: -0.1, whites: 0.2, cdlSat: 0.7, gain: w(320, 0.14), hsl: { green: hs(12, 0.45), yellow: hs(0, 0.7) }, skinSafe: true },
    { grain: 0.1 }),
  S("cream-portrait", "Cream Portrait", "Photo genres", "film-p400", "Soft cream portrait: warm ivory highlights, gentle contrast, calm backgrounds, glowing skin.",
    { gain: w(35, 0.2), gamma: w(25, 0.1), contrast: 0.2, blacks: -0.1, whites: 0.12, cdlSat: 1.05, hsl: { green: hs(-10, 0.6), blue: hs(0, 0.6) } },
    { grain: 0.15, glow: 0.2 }),
  S("street", "Gritty Street", "Photo genres", "film-s400", "Street photography: hard light, low colour, deep shadows and visible grain.",
    { cdlSat: 0.5, contrast: 0.45, blacks: -0.35, lift: w(30, 0.22), gain: w(200, 0.08, -0.15) },
    { grain: 0.55, grainSize: 1.3, vignette: 0.3, acutance: 0.4 }),
  S("landscape", "Landscape Vivid", "Photo genres", "film-e100", "Landscape colour: lush greens, deep saturated sky, clear air and protected highlights.",
    { vibrance: 0.25, contrast: 0, whites: -0.12, hsl: { green: hs(-16, 1.45, 1.05), blue: hs(-14, 1, 0.95), cyan: hs(0, 1.15), yellow: hs(-8, 1.2) } },
    { grain: 0.05 }),
  S("product", "Clean Commercial", "Photo genres", "neutral", "Modern commercial: bright neutral whites, clean blacks, accurate colour with a touch of polish.",
    { whites: 0.5, gamma: w(0, 0, 0.1), blacks: -0.2, contrast: 0.3, cdlSat: 0.9, gain: w(215, 0.05) },
    { grain: 0 }),
  S("food", "Warm Food", "Photo genres", "film-g200", "Food photography: warm and appetising, rich reds and golden yellows, cool tones calmed.",
    { gain: w(55, 0.25), whites: 0.25, contrast: 0.1, vibrance: 0.35, hsl: { red: hs(0, 1.15), yellow: hs(-5, 1.2), blue: hs(0, 0.6) } },
    { grain: 0.1 }),
  S("wedding", "Airy Wedding", "Photo genres", "film-p160", "Light and airy: bright, low contrast, pale greens, soft warm whites, skin left natural.",
    { whites: 0.6, gamma: w(25, 0.05, 0.4), contrast: -0.25, cdlSat: 0.8, hsl: { green: hs(-15, 0.6, 1.15) }, skinSafe: true, curves: { master: [[0, 0.02], [0.5, 0.62], [1, 1]] } },
    { grain: 0.1, glow: 0.25 }),
  S("documentary", "Documentary", "Photo genres", "film-r100", "Honest documentary colour: muted, natural, a little cool-green, never pretty for its own sake.",
    { lift: w(160, 0.25), gain: w(45, 0.06), cdlSat: 0.65, contrast: -0.1 },
    { grain: 0.35 }),

  // ---------------------------------------------------------------- Creator
  S("clean-creator", "Clean Creator", "Creator", "neutral", "Bright, clean feed colour: lifted exposure, clear whites, gentle punch, true skin.",
    { vibrance: 0.35, whites: 0.3, gamma: w(35, 0.03, 0.15), contrast: -0.05, fade: 0.05, gain: w(35, 0.18), hsl: { blue: hs(0, 1.1), cyan: hs(0, 1.1) }, skinSafe: true },
    { grain: 0 }),
  S("moody-feed", "Moody Forest", "Creator", "kinora-k1", "Moody feed: dark, desaturated forest greens, olive and teal, warm skin kept alive.",
    { gain: w(45, 0.1, -0.3), gamma: w(130, 0.12), fade: 0.2, cdlSat: 0.62, hsl: { green: hs(20, 0.5, 0.9), blue: hs(-10, 0.5), yellow: hs(-15, 0.7) }, lift: w(170, 0.14), contrast: 0.25, skinSafe: true },
    { grain: 0.25 }),
  S("pastel", "Pastel High-Key", "Creator", "film-h400", "Pastel and high-key: bright, soft, pink-and-mint tints, colour lightened rather than strong.",
    { whites: 0.45, gamma: w(0, 0, 0.2), fade: 0.18, contrast: -0.3, cdlSat: 0.8, splitShadowHue: 300, splitShadow: 0.2, splitHighlightHue: 170, splitHighlight: 0.35, hsl: { green: hs(20, 0.7, 1.15) },
      curves: { master: c([0, 0], [0.5, 0.58], [0.85, 0.96], [1, 1]) } },
    { grain: 0.05 }),
  S("dream-mist", "Dream Mist", "Creator", "film-p400", "Dreamy and misty: lights blooming through a soft haze, pastel lavender shadows, low contrast.",
    { fade: 0.25, contrast: -0.25, cdlSat: 0.8, lift: w(285, 0.35), gamma: w(300, 0.08), gain: w(40, 0.05) },
    { mist: 0.75, mistSpread: 0.7, glow: 0.4, grain: 0.1 }),

  PF("cine-vlog", "Cine Vlog", "Creator", "film-250d", "シネマ風: one tap of cinema for iPhone and DJI footage. A daylight negative on the standard print, printed light with a touch less green light: gentle contrast, soft highlights that hold phone skies, calm teal shadows, clean whites and even, flattering skin.",
    { negative: "kodak5207", print: "kodak2383", printDensity: -3, printTrims: [0, -1, 0] },
    { lift: w(188, 0.34), gamma: w(20, 0.07), gain: w(36, 0.1), contrast: -0.14, blacks: -0.1, cdlSat: 1.02, splitShadowHue: 190, splitShadow: 0.35, hsl: { red: hs(0, 0.88), green: hs(28, 0.6), blue: hs(-8, 0.9), cyan: hs(0, 1.15), yellow: hs(-6, 0.8) }, skinSafe: true },
    { grain: 0.1, halation: 0.15, rolloff: 0.35, skinLine: 1, skinRange: 0.85, skinWarmth: -0.6, skinDeep: 0.4 }, { nameJa: "シネマ風" }),
  S("bold-pop", "Bold Pop", "Creator", "neutral", "Loud, bright and clean: saturated colour, punchy contrast, cool blue-magenta shadows.",
    { cdlSat: 1.35, contrast: 0.35, whites: 0.15, lift: w(270, 0.15), hsl: { red: hs(-6, 1.2), blue: hs(10, 1.2), yellow: hs(0, 1.15) } },
    { grain: 0 }),

  // ---------------------------------------------------------------- Regional (colour habits only)
  S("airy-japanese", "Airy Japanese", "Regional", "film-p160", "Bright, airy Japanese photo colour: overexposed and soft, cyan-mint shadows, quiet greens, clean skin.",
    { whites: 0.3, gamma: w(180, 0.05, 0.25), contrast: -0.3, fade: 0.15, cdlSat: 0.75, lift: w(180, 0.28), gain: w(185, 0.1), hsl: { green: hs(25, 0.6, 1.1), red: hs(0, 0.85) }, skinSafe: true, curves: { master: [[0, 0.03], [0.5, 0.6], [1, 1]] } },
    { grain: 0.1 }),
  S("bright-korean", "Bright Korean", "Regional", "neutral", "Clean, bright Korean drama colour: luminous skin, soft pink warmth, clear whites, calm greens.",
    { whites: 0.35, gamma: w(345, 0.04, 0.15), contrast: 0, blacks: -0.08, cdlSat: 0.8, splitHighlightHue: 345, splitHighlight: 0.8, gain: w(345, 0.11), hsl: { green: hs(22, 0.75) } },
    { glow: 0.18, grain: 0 }),
  S("hk-neon", "Hong Kong Neon 90s", "Regional", "film-5293", "Nineties Hong Kong night cinema: green-cyan shadows, hot reds and ambers, step-printed grain and glow.",
    { lift: w(160, 0.34), gamma: w(150, 0.1), gain: w(30, 0.16), cdlSat: 1.2, contrast: 0.35, hsl: { red: hs(0, 1.35), yellow: hs(-10, 1.2), green: hs(20, 1.1) } },
    { grain: 0.45, grainSize: 1.2, halation: 0.5 }),
  S("vivid-hindi", "Vivid Hindi Cinema", "Regional", "film-5250", "Bright, celebratory Hindi cinema colour: rich magentas and reds, gold light, lush saturated greens.",
    { cdlSat: 1.25, gain: w(45, 0.14), lift: w(320, 0.14), contrast: 0.2, hsl: { red: hs(-10, 1.3), magenta: hs(0, 1.5), green: hs(-10, 1.2) }, skinSafe: true },
    { glow: 0.15, halation: 0.25, skinProtect: 0.6 }),
  S("west-african", "Warm West African", "Regional", "film-u400", "Warm West African studio colour: rich, glowing deep skin, earthy warmth, saturated textiles and sky.",
    { gain: w(38, 0.22), gamma: w(25, 0.08), contrast: 0.45, blacks: -0.15, cdlSat: 1.15, hsl: { red: hs(4, 1.1), blue: hs(0, 1.2), yellow: hs(-6, 1.15), magenta: hs(0, 0.8) } },
    { grain: 0.2 }),
  S("cool-nordic", "Cool Nordic", "Regional", "film-r100", "Scandinavian light: cool and clean, pale desaturated colour, soft contrast, white walls kept white.",
    { gain: w(205, 0.38), gamma: w(200, 0.12, 0.12), cdlSat: 0.5, contrast: -0.05, whites: 0.3, hsl: { green: hs(20, 0.6), yellow: hs(0, 0.7), red: hs(0, 0.85) } },
    { grain: 0.1 }),

  // ---------------------------------------------------------------- Light & time
  S("golden-hour", "Golden Hour", "Light & time", "film-g200", "Warm, low sun: honey highlights, long amber glow, soft warm shadows. Nostalgic and golden.",
    { gain: w(30, 0.35), gamma: w(35, 0.12), lift: w(15, 0.04), vibrance: 0.25, whites: 0.1, splitHighlightHue: 30, splitHighlight: 0.8 },
    { halation: 0.45, glow: 0.25, grain: 0.2 }),
  S("blue-hour", "Blue Hour", "Light & time", "kinora-k1", "Just after sunset: deep blue everywhere, darker overall, warm lights popping out of the dusk.",
    { gain: w(232, 0.32, -0.15), gamma: w(240, 0.22), lift: w(250, 0.15), cdlSat: 0.9, hsl: { yellow: hs(0, 1.4), red: hs(0, 1.2) } },
    { halation: 0.35, grain: 0.2 }),
  S("tungsten-night", "Tungsten Night", "Light & time", "film-500t", "Uncorrected tungsten light at night: everything amber, deep shadows, glowing bulbs.",
    { gain: w(32, 0.45, -0.3), gamma: w(30, 0.2), lift: w(220, 0.12), contrast: 0.4, blacks: -0.3 },
    { halation: 0.6, grain: 0.3 }),
  S("sodium", "Sodium Street", "Light & time", "film-500t", "Sodium-vapour streetlight: near-monochrome orange, blues and greens gone, heavy night grain.",
    { cdlSat: 0.2, gain: w(30, 0.5), gamma: w(30, 0.4), lift: w(25, 0.2), contrast: 0.3, fade: 0.1 },
    { grain: 0.45, halation: 0.5 }),
  S("neon-night", "Neon Night", "Light & time", "kinora-k1", "Rain-slick neon: green-cyan shadows, magenta and red signs, glowing light.",
    { lift: w(165, 0.38), gamma: w(175, 0.08), gain: w(320, 0.14, -0.15), cdlSat: 1.2, contrast: 0.3, splitHighlightHue: 320, splitHighlight: 0.9, hsl: { red: hs(-20, 1.4), blue: hs(25, 1.3), magenta: hs(0, 1.4) } },
    { halation: 0.45, bloom: 0.35, grain: 0.25, skinProtect: 0.35 }),
  S("fluorescent", "Fluorescent", "Light & time", "film-s400", "Office tubes and late shops: sickly green light, flat, skin a little pale.",
    { gain: w(125, 0.2), gamma: w(130, 0.14), lift: w(150, 0.08), cdlSat: 0.8, contrast: 0.05, hsl: { red: hs(0, 0.8) } },
    { grain: 0.3 }),

  S("midday", "Midday Sun", "Light & time", "film-r100f", "Hard noon light: deep blue sky, crisp black shadows, bright clean whites.",
    { contrast: 0.7, blacks: -0.5, whites: 0.3, cdlSat: 1.2, gain: w(40, 0.08), hsl: { blue: hs(-12, 1.3, 0.8) } },
    { grain: 0.05 }),
  S("dawn", "Dawn Pink", "Light & time", "film-p160", "First light: soft pink-violet highlights, cool blue shadows, low and gentle contrast.",
    { contrast: -0.2, splitHighlightHue: 330, splitHighlight: 0.8, splitShadowHue: 225, splitShadow: 0.7, cdlSat: 0.85, gamma: w(0, 0, 0.1) },
    { glow: 0.2, grain: 0.1 }),
  PF("sakura-print", "Sakura Print", "Light & time", "film-50d", "桜: spring blossom colour. A fine-grain negative on a lightly flashed soft print, printed light and a little magenta: soft pastel pinks, airy highlights, fresh pale greens and rosy, natural skin. A seasonal look for spring.",
    { negative: "kodak5203", print: "fuji3513di", printDensity: -4, printTrims: [0, 2, 0], flashPrint: 0.25 },
    { whites: 0.35, contrast: -0.2, fade: 0.08, cdlSat: 0.88, splitHighlightHue: 345, splitHighlight: 0.4, splitShadowHue: 300, splitShadow: 0.12,
      hsl: { magenta: hs(0, 1.25, 1.08), red: hs(-8, 0.95, 1.05), green: hs(12, 0.8, 1.12), blue: hs(-8, 0.8, 1.1), yellow: hs(-6, 0.85) }, skinSafe: true },
    { grain: 0.12, halation: 0.15, glow: 0.15, rolloff: 0.25, skinLine: 0.9, skinRange: 0.8, skinWarmth: 0 }, { nameJa: "桜", season: SPRING }),

  // ---------------------------------------------------------------- Art & print
  S("cyanotype", "Cyanotype", "Art & print", "mono", "Iron-blue sun print: Prussian blue shadows to pale cyan-white paper.",
    { contrast: 0.1, curves: { r: c([0, 0], [0.5, 0.22], [1, 0.78]), g: c([0, 0.06], [0.5, 0.42], [1, 0.92]), b: c([0, 0.2], [0.5, 0.72], [1, 1]) } },
    { grain: 0.2, grainSize: 1.1 }),
  S("sepia", "Sepia", "Art & print", "mono", "Classic sepia-toned print: warm brown-gold tones, soft paper highlights.",
    { fade: 0.08, curves: { r: c([0, 0.06], [0.5, 0.62], [1, 1]), g: c([0, 0.03], [0.5, 0.48], [1, 0.94]), b: c([0, 0], [0.5, 0.32], [1, 0.8]) } },
    { grain: 0.2 }),
  S("tobacco", "Tobacco Toned", "Art & print", "mono", "Dark tobacco-brown toning: dense, chocolate shadows and amber highlights.",
    { contrast: 0.3, curves: { r: c([0, 0.03], [0.5, 0.46], [1, 0.95]), g: c([0, 0.01], [0.5, 0.32], [1, 0.82]), b: c([0, 0], [0.5, 0.18], [1, 0.58]) } },
    { grain: 0.3, vignette: 0.3 }),
  S("platinum", "Platinum Print", "Art & print", "mono", "Platinum-palladium print: long soft greys, warm neutral tone, matte velvet blacks.",
    { contrast: -0.22, fade: 0.2, curves: { r: c([0, 0.08], [0.5, 0.55], [1, 0.97]), g: c([0, 0.07], [0.5, 0.52], [1, 0.95]), b: c([0, 0.05], [0.5, 0.46], [1, 0.88]) } },
    { grain: 0.15 }),
  S("lith", "Lith Print", "Art & print", "mono", "Lith-developed print: hard grainy dark shadows, glowing peach-salmon highlights.",
    { contrast: 0.5, curves: { r: c([0, 0.02], [0.3, 0.2], [0.6, 0.72], [1, 1]), g: c([0, 0.01], [0.3, 0.13], [0.6, 0.58], [1, 0.9]), b: c([0, 0], [0.3, 0.08], [0.6, 0.47], [1, 0.8]) } },
    { grain: 0.65, grainSize: 1.5 }),
  S("hand-tinted", "Hand-Tinted", "Art & print", "neutral", "An old hand-coloured photograph: soft greys on warm paper with pale washes of colour.",
    { cdlSat: 0.3, fade: 0.3, contrast: -0.2, splitHighlightHue: 45, splitHighlight: 1, splitShadowHue: 30, splitShadow: 0.5, hsl: { red: hs(0, 1.8), blue: hs(0, 1.5), green: hs(0, 1.4) } },
    { grain: 0.25, vignette: 0.35 }),
  S("duotone", "Blue-Orange Duotone", "Art & print", "mono", "A two-ink duotone: deep blue shadows into warm orange highlights.",
    { curves: { r: c([0, 0.08], [0.5, 0.56], [1, 1]), g: c([0, 0.06], [0.5, 0.44], [1, 0.9]), b: c([0, 0.32], [0.5, 0.42], [1, 0.62]) } },
    { grain: 0.1 }),
  S("infrared", "Infrared Glow", "Art & print", "film-ir40", "False-colour infrared: foliage turned red-gold, strange skies, a glowing haze around light.",
    { contrast: 0.2, cdlSat: 1.1 },
    { halation: 0.5, glow: 0.35, grain: 0.3, skinProtect: 0.4 }),
  S("ir-mono", "Infrared Mono", "Art & print", "mono", "Black-and-white infrared: white glowing leaves, near-black skies, a dreamlike halo.",
    { contrast: 0.25, hsl: { green: hs(0, 1, 2), yellow: hs(0, 1, 1.6), blue: hs(0, 1, 0.3), cyan: hs(0, 1, 0.45) } },
    { glow: 0.5, grain: 0.35 }),
  S("riso", "Riso Two-Ink", "Art & print", "neutral", "Risograph-style print: two fluorescent inks, pink and teal, coarse grain and a papery fade.",
    { cdlSat: 0.35, fade: 0.3, contrast: 0.4, splitShadowHue: 200, splitShadow: 1, splitHighlightHue: 330, splitHighlight: 0.9 },
    { grain: 0.8, grainSize: 2, grainType: "crystal" }),
];

/**
 * Skin defaults, calibrated on a licensed face set of fair, medium and deep
 * skin (18 faces with hand-placed boxes; see skin.ts):
 *
 *  - skinDeep (Deep skin detail): looks whose toe darkened deep skin far more
 *    than fair skin (deep skin at 0.59–0.75× its neutral lightness against
 *    0.78–0.93× for fair). 0.7 brings deep/fair parity from about 0.80–0.86 to
 *    0.89–0.94; the hardest looks keep a little more of their crush (Bleach
 *    Bypass and Gritty Street 0.6, Lith Print 0.5: its hard shadows are the look).
 *  - skinProtect: looks that pushed fair skin orange (too much chroma) or
 *    magenta get a modest protect, so faces stay believable while the rest of
 *    the frame keeps the look.
 *
 * Both need to see where the faces are, so they live in the renderer: photo,
 * video and before/after exports carry them, .cube files can't.
 */
const SKIN_DEFAULTS: Record<string, Partial<LabParams>> = {
  bleach: { skinDeep: 0.6 }, street: { skinDeep: 0.6 }, lith: { skinDeep: 0.5 },
  "neon-night": { skinDeep: 0.7 }, editorial: { skinDeep: 0.7 }, midday: { skinDeep: 0.7 }, cross: { skinDeep: 0.7 },
  postcard: { skinDeep: 0.7 }, "hk-neon": { skinDeep: 0.7 }, "green-melancholy": { skinDeep: 0.7 }, "cp-12": { skinDeep: 0.7 }, "cp-18": { skinDeep: 0.7 },
  dslr: { skinProtect: 0.35 }, "west-african": { skinProtect: 0.35 }, "three-strip": { skinProtect: 0.35 }, epic: { skinProtect: 0.35 },
  food: { skinProtect: 0.35 }, "sunlit-print": { skinProtect: 0.35 }, "y2k-flash": { skinProtect: 0.35 }, "bold-pop": { skinProtect: 0.35 },
  lurid: { skinProtect: 0.35 }, "golden-hour": { skinProtect: 0.4 }, "dream-mist": { skinProtect: 0.4 }, vhs: { skinProtect: 0.4 },
};
for (const r of STYLE_RECIPES) {
  const d = SKIN_DEFAULTS[r.id.replace(/^style-/, "")];
  if (d) r.preset = { ...r.preset, ...d };
}
for (const k of Object.keys(SKIN_DEFAULTS)) if (!STYLE_RECIPES.some(r => r.id === `style-${k}`)) throw new Error(`Skin defaults: unknown style ${k}`);

/** Is a seasonal look in season this month (local)? */
export const inSeason = (s: Season | undefined, d = new Date()) => !!s && s.months.includes(d.getMonth() + 1);
