import { LOOKS_BY_SECTION, type LookSection } from "@/lib/lab/pipeline";

/** Filter chips for the look sections (Signature, Cinema, Photo, …). */
export function SectionChips({ value, onChange, dark = false }: { value: LookSection; onChange: (s: LookSection) => void; dark?: boolean }) {
  return (
    <div className="-mx-1 flex gap-1.5 overflow-x-auto px-1" role="tablist" aria-label="Look sections">
      {LOOKS_BY_SECTION.map(({ section, looks }) => {
        const on = section === value;
        const base = dark
          ? (on ? "border-white bg-white text-black" : "border-white/25 text-white/85")
          : (on ? "border-[var(--lab-accent)] bg-[var(--lab-accent)] text-[var(--lab-bg)]" : "border-[var(--lab-line)] text-[var(--lab-fg)]");
        return (
          <button key={section} type="button" role="tab" aria-selected={on} onClick={() => onChange(section)}
            data-testid={`look-section-${section.toLowerCase().replace(/[^a-z]+/g, "-")}`}
            className={`min-h-[36px] shrink-0 whitespace-nowrap rounded-full border px-3 text-xs ${base}`}>
            {section} <span className="opacity-60">{looks.length}</span>
          </button>
        );
      })}
    </div>
  );
}
