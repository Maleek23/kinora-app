import { LOOKS, sectionOf, type Stock } from "@/lib/lab/pipeline";

/**
 * Film-shelf data for Develop's film-stock picker, derived from Kinora's own
 * film looks (Cinema, Photo, Slide & Instant, Black & White). No brand names:
 * canisters show each look's Kinora name, code and ISO.
 */
export interface FilmFamily {
  id: "neg" | "slide" | "bw" | "cine";
  label: string;
  /** Section in the look library. */
  section: Stock["section"];
  /** Canister colours and the film base / edge-print colours for the strip. */
  fam: string; fam2: string; ink: string; base: string; edge: string;
}

export const FILM_FAMILIES: FilmFamily[] = [
  { id: "neg", label: "Colour negative", section: "Photo", fam: "#B5532E", fam2: "#6E2A12", ink: "#FFF1E6", base: "rgba(206,112,48,.92)", edge: "#2A1204" },
  { id: "slide", label: "Slide & instant", section: "Slide & Instant", fam: "#34407A", fam2: "#1B2350", ink: "#EEF0FF", base: "rgba(222,226,234,.9)", edge: "#1B2350" },
  { id: "bw", label: "Black & white", section: "Black & White", fam: "#3A3734", fam2: "#191716", ink: "#F2EFEA", base: "rgba(150,146,140,.9)", edge: "#151312" },
  { id: "cine", label: "Motion picture", section: "Cinema", fam: "#7A1E22", fam2: "#3B0B0E", ink: "#FFE9E4", base: "rgba(176,82,40,.92)", edge: "#2A0C04" },
];

/** The short code on a look's chip and canister: the first word of its name when it reads like one ("N-500T", "K-1"). */
export function lookCode(name: string | undefined): string {
  if (!name) return "RAW";
  const first = name.split(/\s+/)[0];
  if (/^[A-Z]{1,3}-[A-Z0-9.]+$/.test(first)) return first;
  if (/^kinora neutral$/i.test(name)) return "RAW";
  // No code in the name: its initials ("Dye Transfer" → "DT")
  return name.split(/\s+/).map(w => w[0]).join("").replace(/[^A-Za-z0-9]/g, "").slice(0, 4).toUpperCase() || "LOOK";
}

/** The rest of the name after the code ("Night Cine"). */
export function lookTitle(name: string | undefined): string {
  if (!name) return "Original";
  const code = lookCode(name);
  if (code === "RAW") return "Original";
  return name.startsWith(code + " ") ? name.slice(code.length + 1) : name;
}

/** Film speed, read from the code ("N-500T" → 500, "K-64" → 64); null when the code has none. */
export function lookIso(name: string | undefined): number | null {
  const m = /^[A-Z]{1,3}-(\d{2,4})/.exec(lookCode(name));
  return m ? Number(m[1]) : null;
}

/** The lab process printed on a canister. */
export function processFor(l: Stock): string {
  const s = sectionOf(l);
  if (s === "Cinema") return "ECN-2";
  if (s === "Photo") return "C-41";
  if (s === "Black & White") return "B&W";
  if (/instant|peel/i.test(l.name)) return "INSTANT";
  if (/^K-/.test(lookCode(l.name))) return "K-14";
  return "E-6";
}

export interface Canister { look: Stock; code: string; title: string; iso: number | null; proc: string; family: FilmFamily }

/** Every film look on the shelf, grouped by family. */
export function filmShelf(): { family: FilmFamily; cans: Canister[] }[] {
  return FILM_FAMILIES.map((family) => ({
    family,
    cans: LOOKS.filter((l) => sectionOf(l) === family.section).map((l) => ({
      look: l, code: lookCode(l.name), title: lookTitle(l.name), iso: lookIso(l.name), proc: processFor(l), family,
    })),
  })).filter((g) => g.cans.length);
}

export function familyOf(lookId: string): FilmFamily | null {
  const l = LOOKS.find((x) => x.id === lookId);
  if (!l) return null;
  return FILM_FAMILIES.find((f) => f.section === sectionOf(l)) ?? null;
}
