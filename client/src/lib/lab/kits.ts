/**
 * The front of the look library: about ten hero looks and a few kits, named the way people
 * describe what they want ("night", "flash", "soft skin"), plus a search that understands
 * those words. The full library stays one tap away under All.
 *
 * No film-brand names here, in kit names or in the search words: stock names are trademarks
 * of their makers (see docs/design/film-library). Searching a brand finds nothing on purpose.
 */
import { LOOKS, sectionOf, type Stock } from "./pipeline";

/** The hero shelf ("For you" after the person's favourites), in order. */
export const HERO_LOOKS = [
  "kinora-k1",        // Kinora Print, the house look
  "style-y2k-flash",  // direct flash with a date stamp
  "body-pocket-ccd",  // digicam
  "film-p400",        // portrait, warm skin
  "film-500t",        // night, glowing practicals
  "style-cine-vlog",  // one tap of cinema for phone footage
  "film-g200",        // golden summer
  "style-wedding",    // airy wedding
  "film-160s",        // soft skin
  "film-m400",        // gritty black and white
];

export interface Kit { id: string; name: string; blurb: string; looks: string[]; words: string[] }

/** Looks grouped by what they're for. A look can be in more than one kit. */
export const KITS: Kit[] = [
  {
    id: "digicam", name: "Digicam", blurb: "2000s pocket cameras and camcorders",
    looks: ["body-pocket-ccd", "dig-ccd", "style-ccd", "style-digicam", "dig-early", "style-dv"],
    words: ["digicam", "ccd", "digital camera", "point and shoot", "2000s", "y2k", "camcorder", "retro"],
  },
  {
    id: "flash", name: "Flash", blurb: "Direct flash, party nights, throwaway cameras",
    looks: ["style-y2k-flash", "body-c35-flash", "body-disposable", "body-instant"],
    words: ["flash", "y2k", "party", "disposable", "throwaway", "instant", "night out"],
  },
  {
    id: "night", name: "Night", blurb: "City lights, neon and tungsten",
    looks: ["film-500t", "style-neon-night", "style-tokyo-night-print", "style-tungsten-night", "style-sodium", "style-hk-neon"],
    words: ["night", "neon", "city", "tungsten", "street lights", "low light", "dark"],
  },
  {
    id: "skin", name: "Skin", blurb: "Portraits with soft, true skin on every tone",
    looks: ["film-p400", "film-160s", "style-cream-portrait", "style-bright-korean", "style-dream-mist", "style-clean-creator"],
    words: ["skin", "portrait", "soft", "glow", "clean", "selfie", "face", "people"],
  },
  {
    id: "wedding", name: "Wedding", blurb: "Airy, bright and gentle",
    looks: ["style-wedding", "style-cream-portrait", "film-160s", "film-h400", "style-pastel", "style-dream-mist"],
    words: ["wedding", "bride", "airy", "pastel", "bright", "light", "event"],
  },
];

/** Extra plain words for single looks or sections, beyond names, notes and kits. */
const WORDS: Record<string, string[]> = {
  "film-g200": ["golden", "summer", "warm", "travel", "holiday"],
  "style-golden-hour": ["golden", "sunset", "warm", "summer"],
  "style-cine-vlog": ["vlog", "video", "iphone", "phone", "cinematic", "cinema"],
  "style-teal-orange": ["cinematic", "movie", "blockbuster"],
  "style-vhs": ["vhs", "tape", "retro", "camcorder", "90s"],
  "style-hi8": ["camcorder", "home video", "90s", "retro"],
  "film-m400": ["black and white", "bw", "b&w", "mono", "grain", "gritty"],
  "film-m250": ["black and white", "bw", "b&w", "mono", "cinema"],
  "kinora-k1": ["kinora", "signature", "print", "house"],
};

/** The looks in a kit, in order; [] for an unknown kit. */
export const kitLooks = (id: string): Stock[] =>
  (KITS.find(k => k.id === id)?.looks ?? []).map(l => LOOKS.find(x => x.id === l)).filter((l): l is Stock => !!l);

const norm = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9&]+/g, " ").trim();

let index: { look: Stock; text: string; hero: boolean }[] | null = null;
function searchIndex() {
  if (index) return index;
  const kitWords = new Map<string, string[]>();
  for (const k of KITS) for (const id of k.looks) kitWords.set(id, [...(kitWords.get(id) ?? []), k.name, ...k.words]);
  const bw = new Set(LOOKS.filter(l => sectionOf(l) === "Black & White" || /mono|noir|silver/i.test(l.name)).map(l => l.id));
  index = LOOKS.filter(l => l.id !== "neutral").map(l => ({
    look: l,
    hero: HERO_LOOKS.includes(l.id),
    text: ` ${norm([l.name, l.note ?? "", sectionOf(l), l.family ?? "", ...(kitWords.get(l.id) ?? []), ...(WORDS[l.id] ?? []),
      ...(bw.has(l.id) ? ["black and white", "bw", "b&w", "mono"] : [])].join(" "))} `,
  }));
  return index;
}

/**
 * Looks matching every word of the query, in names, notes, sections, kits and plain words.
 * Looks with the words in their name come first, then hero looks. An empty query matches nothing.
 */
export function searchLooks(query: string): Stock[] {
  const words = norm(query).split(" ").filter(Boolean);
  if (!words.length) return [];
  const hits = searchIndex().filter(e => words.every(w => e.text.includes(w)));
  const score = (e: (typeof hits)[number]) =>
    (words.every(w => norm(e.look.name).includes(w)) ? 4 : 0) + (e.hero ? 2 : 0) + (words.some(w => e.text.includes(` ${w}`)) ? 1 : 0);
  return hits.map((e, i) => ({ e, i, s: score(e) })).sort((a, b) => b.s - a.s || a.i - b.i).map(x => x.e.look);
}
