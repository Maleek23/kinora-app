import { LOOKS, LOOKS_BY_SECTION, type LookSection } from "@/lib/lab/pipeline";

/** A section of the look strip, or every look at once. */
export type LookFilter = LookSection | "All";
export const looksFor = (f: LookFilter) => (f === "All" ? LOOKS : LOOKS_BY_SECTION.find(g => g.section === f)?.looks ?? LOOKS);

/** Pill filters for the look strip: All, Signature, Cinema, Photo, … */
export function SectionChips({ value, onChange, dark = false }: { value: LookFilter; onChange: (s: LookFilter) => void; dark?: boolean }) {
  const all: { section: LookFilter; count: number }[] = [{ section: "All", count: LOOKS.length }, ...LOOKS_BY_SECTION.map(g => ({ section: g.section as LookFilter, count: g.looks.length }))];
  return (
    <div className="-mx-1 flex gap-1.5 overflow-x-auto px-1" role="tablist" aria-label="Look sections">
      {all.map(({ section, count }) => {
        const on = section === value;
        const base = dark
          ? (on ? "border-white bg-white text-black" : "border-transparent text-white/85 hover:bg-white/10")
          : (on ? "border-[var(--lab-accent)] bg-[var(--lab-accent)] text-[var(--lab-accent-fg)]" : "border-[var(--lab-line)] text-[var(--lab-fg)] hover:border-[var(--lab-muted)]");
        return (
          <button key={section} type="button" role="tab" aria-selected={on} onClick={() => onChange(section)}
            data-testid={`look-section-${section.toLowerCase().replace(/[^a-z]+/g, "-")}`}
            className={`min-h-[44px] shrink-0 whitespace-nowrap rounded-full border px-4 text-sm transition-colors duration-150 ${base}`}>
            {section} <span className="opacity-60">{count}</span>
          </button>
        );
      })}
    </div>
  );
}
