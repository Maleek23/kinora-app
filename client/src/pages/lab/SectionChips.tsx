import { Shuffle } from "lucide-react";
import { LOOKS, LOOKS_BY_SECTION, STYLES_BY_FAMILY, sectionOf, type LookSection, type Stock } from "@/lib/lab/pipeline";
import { prefs as lookPrefs } from "@/lib/lab/looklib";
import { STARTER_LOOKS } from "@/lib/firstrun";
import { inSeason, type StyleFamily } from "@/lib/lab/styles";
import { KITS, kitLooks } from "@/lib/lab/kits";
import { activeDrop, dropLooks } from "@/lib/lab/drops";

/** The real film stocks, grouped under one "Film" chip with these as sub-chips. */
export const FILM_SECTIONS: LookSection[] = ["Cinema", "Photo", "Slide & Instant", "Black & White"];
const FILM_LOOKS = LOOKS_BY_SECTION.filter(g => FILM_SECTIONS.includes(g.section));
const isFilm = (f: string) => f === "Film" || (FILM_SECTIONS as string[]).includes(f);

/** A section of the look strip, a kit, one family of the style library, all film stocks, the seasonal looks, or every look at once. */
export type LookFilter = LookSection | "For you" | "Drop" | "All" | "Film" | "Seasonal" | `fam:${StyleFamily}` | `kit:${string}`;
/** The kits as filters, for the chip rows: "kit:night" and so on. */
export const KIT_FILTERS = KITS.map(k => ({ id: `kit:${k.id}` as LookFilter, label: k.name, n: k.looks.length }));
/** A filter's label on its chip. */
export const filterLabel = (f: LookFilter) => f === "Drop" ? activeDrop().name : f.startsWith("kit:") ? KITS.find(k => `kit:${k.id}` === f)?.name ?? f : f.startsWith("fam:") ? f.slice(4) : f;
/** "For you": the person's favourite looks (onboarding pins its picks), then a few starters. A short list to begin with; All is one tap away. */
export const forYouLooks = () => {
  const favs = lookPrefs.get().favs.filter(k => k.startsWith("k:")).map(k => k.slice(2));
  const ids = [...new Set([...favs, ...STARTER_LOOKS])];
  return ids.map(id => LOOKS.find(l => l.id === id)).filter((l): l is (typeof LOOKS)[number] => !!l);
};
/** The strip's first filter: For you when the current look is in it (or there is none), else the current look's own section. */
export const startSection = (look?: Stock | null): LookFilter => {
  if (!look || forYouLooks().some(l => l.id === look.id)) return "For you";
  const s = sectionOf(look);
  return s === "Signature" ? "For you" : s;
};
/** Seasonal looks, the ones in season this month first. Out of season they stay here and in their family. */
export const seasonalLooks = (d = new Date()) => {
  const all = LOOKS.filter(l => l.season);
  return [...all.filter(l => inSeason(l.season, d)), ...all.filter(l => !inSeason(l.season, d))];
};
export const looksFor = (f: LookFilter) => {
  if (f === "All") return LOOKS;
  if (f === "For you") return forYouLooks();
  if (f === "Seasonal") return seasonalLooks();
  if (f === "Drop") return dropLooks(activeDrop());
  if (f === "Film") return FILM_LOOKS.flatMap(g => g.looks);
  if (f.startsWith("kit:")) return kitLooks(f.slice(4));
  if (f.startsWith("fam:")) return STYLES_BY_FAMILY.find(g => g.family === f.slice(4))?.looks ?? LOOKS;
  return LOOKS_BY_SECTION.find(g => g.section === f)?.looks ?? LOOKS;
};
/** A random style, from the given family when the strip shows one. */
export const surpriseStyle = (f: LookFilter): string => {
  const pool = f.startsWith("fam:") ? looksFor(f) : STYLES_BY_FAMILY.flatMap(g => g.looks);
  return pool[Math.floor(Math.random() * pool.length)].id;
};
const tid = (s: string) => s.toLowerCase().replace(/[^a-z]+/g, "-");

/** Pill filters for the look strip: All, Signature, Styles (with its families), Cinema, … */
export function SectionChips({ value, onChange, dark = false, onSurprise }: { value: LookFilter; onChange: (s: LookFilter) => void; dark?: boolean; onSurprise?: () => void }) {
  const rest = LOOKS_BY_SECTION.filter(g => !FILM_SECTIONS.includes(g.section)).map(g => ({ section: g.section as LookFilter, count: g.looks.length }));
  const film = { section: "Film" as LookFilter, count: FILM_LOOKS.reduce((n, g) => n + g.looks.length, 0) };
  // All, Signature, Film, Styles, Bodies, …; Seasonal comes second while something is in season, last otherwise
  const seasonal = seasonalLooks();
  const live = seasonal.filter(l => inSeason(l.season)).length;
  const seasonChip = seasonal.length ? [{ section: "Seasonal" as LookFilter, count: seasonal.length }] : [];
  const mine = { section: "For you" as LookFilter, count: forYouLooks().length };
  // For you, the featured drop, then the kits, then the whole library
  const drop = { section: "Drop" as LookFilter, count: activeDrop().looks.length };
  const kits = [drop, ...KIT_FILTERS.map(k => ({ section: k.id, count: k.n }))];
  const all: { section: LookFilter; count: number }[] = live
    ? [mine, ...kits, { section: "All", count: LOOKS.length }, ...seasonChip, ...rest.slice(0, 1), film, ...rest.slice(1)]
    : [mine, ...kits, { section: "All", count: LOOKS.length }, ...rest.slice(0, 1), film, ...rest.slice(1), ...seasonChip];
  const inStyles = value === "Styles" || value.startsWith("fam:");
  const inFilm = isFilm(value);
  const pill = (on: boolean) => dark
    ? (on ? "border-white bg-white text-black" : "border-transparent text-white/85 hover:bg-white/10")
    : (on ? "border-[var(--lab-accent)] bg-[var(--lab-accent)] text-[var(--lab-accent-fg)]" : "border-[var(--lab-line)] text-[var(--lab-fg)] hover:border-[var(--lab-muted)]");
  // camera chips are compact so the viewfinder stays visible; Develop's keep their size
  const size = dark ? "min-h-[28px] px-2.5 text-[11px]" : "min-h-[44px] px-4 text-sm";
  const sub = dark ? "min-h-[26px] px-2.5 text-[10.5px]" : "min-h-[44px] px-3 text-xs";
  return (
    <div className={`flex flex-col ${dark ? "gap-1" : "gap-1.5"}`}>
      <div className={`no-scrollbar -mx-1 flex overflow-x-auto px-1 ${dark ? "gap-1" : "gap-1.5"}`} role="tablist" aria-label="Look sections">
        {all.map(({ section, count }) => {
          const on = section === value || (section === "Styles" && inStyles) || (section === "Film" && inFilm);
          return (
            <button key={section} type="button" role="tab" aria-selected={on} onClick={() => onChange(section)}
              data-testid={`look-section-${tid(section)}`}
              className={`${size} shrink-0 whitespace-nowrap rounded-full border transition-colors duration-150 ${pill(on)}`}>
              {section === "Seasonal" ? <>Seasonal<span lang="ja" className="ml-1 opacity-70">季節</span></> : filterLabel(section)} <span className="opacity-60">{count}</span>
            </button>
          );
        })}
      </div>
      {value === "Seasonal" && (
        <p className={`px-1 ${dark ? "text-[10.5px]" : "text-xs"} ${dark ? "text-white/70" : "text-[var(--lab-muted)]"}`} data-testid="look-seasonal-note">
          {live ? `In season now: ${seasonal.filter(l => inSeason(l.season)).map(l => `${l.nameJa ? `${l.nameJa} ` : ""}${l.name} (${l.season!.label})`).join(", ")}.` : "Nothing is in season this month. Seasonal looks stay in your library all year."}
          {" "}{seasonal.filter(l => !inSeason(l.season)).map(l => `${l.name}: ${l.season!.label}`).join(" · ")}
        </p>
      )}
      {inFilm && (
        <div className={`no-scrollbar -mx-1 flex overflow-x-auto px-1 ${dark ? "gap-1" : "gap-1.5"}`} role="tablist" aria-label="Film types" data-testid="look-film-types">
          {FILM_LOOKS.map(({ section, looks }) => {
            const on = value === section;
            return (
              <button key={section} type="button" role="tab" aria-selected={on} onClick={() => onChange(on ? "Film" : section)}
                data-testid={`look-section-${tid(section)}`}
                className={`${sub} shrink-0 whitespace-nowrap rounded-full border transition-colors duration-150 ${pill(on)}`}>
                {section} <span className="opacity-60">{looks.length}</span>
              </button>
            );
          })}
        </div>
      )}
      {inStyles && (
        <div className={`no-scrollbar -mx-1 flex overflow-x-auto px-1 ${dark ? "gap-1" : "gap-1.5"}`} role="tablist" aria-label="Style families" data-testid="look-families">
          {STYLES_BY_FAMILY.map(({ family, looks }) => {
            const f = `fam:${family}` as LookFilter, on = value === f;
            return (
              <button key={family} type="button" role="tab" aria-selected={on} onClick={() => onChange(on ? "Styles" : f)}
                data-testid={`look-family-${tid(family)}`}
                className={`${sub} shrink-0 whitespace-nowrap rounded-full border transition-colors duration-150 ${pill(on)}`}>
                {family} <span className="opacity-60">{looks.length}</span>
              </button>
            );
          })}
          {onSurprise && (
            <button type="button" onClick={onSurprise} data-testid="look-surprise"
              className={`flex ${sub} shrink-0 items-center gap-1 whitespace-nowrap rounded-full border transition-colors duration-150 ${pill(false)}`}>
              <Shuffle className={dark ? "h-3 w-3" : "h-3.5 w-3.5"} aria-hidden /> Surprise me
            </button>
          )}
        </div>
      )}
    </div>
  );
}
