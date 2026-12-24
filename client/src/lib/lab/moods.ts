import { LOOKS } from "./pipeline";

/**
 * Looks grouped by what people are shooting, not by film type. Each mood is
 * shown on a photo of that kind of scene, so a night look is judged on a night
 * street and a food look on a plate. Names are plain words: no film or camera
 * brands (see the film library naming rules).
 */
export interface Mood {
  id: string;
  name: string;
  blurb: string;
  /** A sample photo of this kind of scene, from /media */
  sample: string;
  /** Look ids, best first */
  looks: string[];
}

export const MOODS: Mood[] = [
  { id: "night-out", name: "Night out", blurb: "Neon, street lights and late trains.", sample: "/media/landing/tokyo-tower-a-1280.webp",
    looks: ["film-500t", "style-neon-night", "style-tokyo-night-print", "style-hk-neon", "style-sodium", "body-c35-flash"] },
  { id: "party-flash", name: "Party and flash", blurb: "Direct flash, a date stamp, the camera everyone passed round.", sample: "/media/landing/src-trio-1280.webp",
    looks: ["style-y2k-flash", "body-pocket-ccd", "body-disposable", "style-ccd", "style-digicam", "dig-ccd"] },
  { id: "golden-hour", name: "Golden hour", blurb: "Warm, low sun and long shadows.", sample: "/media/landing/raw-dunes-before-800.webp",
    looks: ["style-golden-hour", "film-g200", "style-faded-summer", "style-sunlit-print", "style-dawn", "style-epic"] },
  { id: "portraits", name: "Portraits", blurb: "Kind to every skin tone.", sample: "/media/landing/src-closeup-1280.webp",
    looks: ["film-p400", "film-160s", "style-cream-portrait", "style-bright-korean", "style-window-cine", "film-p160"] },
  { id: "soft-dreamy", name: "Soft and dreamy", blurb: "Airy, pale and bright. Weddings, mornings, flowers.", sample: "/media/landing/src-canal-1280.webp",
    looks: ["style-wedding", "style-airy-japanese", "film-h400", "style-pastel", "style-dream-mist", "style-scan-pastel"] },
  { id: "city-travel", name: "City and travel", blurb: "Everyday colour for streets and trips.", sample: "/media/landing/tokyo-street-b-1280.webp",
    looks: ["kinora-k1", "film-u400", "film-s400", "style-street", "style-documentary", "film-c200"] },
  { id: "moody", name: "Moody and cinematic", blurb: "Deep shadows and a film still's colour.", sample: "/media/landing/src-lamp-1280.webp",
    looks: ["style-moody-feed", "style-teal-orange", "style-indie", "film-250d", "style-bleach", "style-nordic-noir"] },
  { id: "food", name: "Food and drink", blurb: "Warm, rich and good enough to eat.", sample: "/media/compare/food-fish-dish-restaurant-1280.jpg",
    looks: ["style-food", "film-e100", "film-g200", "style-tungsten-glow", "film-160c", "style-product"] },
  { id: "outdoors", name: "Outdoors", blurb: "Sea, hills and big skies.", sample: "/media/landing/raw-drone-before-800.webp",
    looks: ["style-landscape", "film-v50", "film-e100", "style-cool-nordic", "film-r100", "film-50d"] },
  { id: "black-white", name: "Black and white", blurb: "From clean silver to pushed grain.", sample: "/media/landing/src-bridge-1280.webp",
    looks: ["film-m400", "film-m250", "mono", "style-silver-gelatin", "style-noir", "style-mono-grit"] },
  { id: "retro", name: "Retro", blurb: "Home video, old prints and faded colour.", sample: "/media/landing/tokyo-street-a-1280.webp",
    looks: ["style-vhs", "style-hi8", "style-dv", "style-seventies", "film-k64", "style-expired"] },
];

const BRANDS = /\b(portra|kodak|fuji|fujifilm|cinestill|ilford|polaroid|agfa|ektar|ektachrome|kodachrome|velvia|provia|superia|tri-?x|hp5|canon|sony|nikon|leica|g7x|ricoh|olympus|instax)\b/i;

/** Problems with the mood list: unknown looks, repeats, brand names. Empty when fine. */
export function moodProblems(moods: Mood[] = MOODS): string[] {
  const out: string[] = [];
  const ids = new Set(LOOKS.map(l => l.id));
  const seen = new Set<string>();
  for (const m of moods) {
    if (seen.has(m.id)) out.push(`${m.id}: id used twice`);
    seen.add(m.id);
    if (m.looks.length < 4) out.push(`${m.id}: needs at least 4 looks`);
    if (new Set(m.looks).size !== m.looks.length) out.push(`${m.id}: a look is listed twice`);
    for (const l of m.looks) if (!ids.has(l)) out.push(`${m.id}: unknown look ${l}`);
    if (BRANDS.test(m.name) || BRANDS.test(m.blurb)) out.push(`${m.id}: brand name in its words`);
    if (!m.sample.startsWith("/media/")) out.push(`${m.id}: sample must be a /media photo`);
  }
  return out;
}

export const moodById = (id: string | null | undefined) => MOODS.find(m => m.id === id) ?? null;
