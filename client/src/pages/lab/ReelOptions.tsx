import type { ReelTextStyle } from "@/lib/lab/reel";

/** Film options shared by Reel and the diary: opening montage, date stamps, a title, the text style. */
export function TextOptions({ montage, setMontage, dates, setDates, title, setTitle, style, setStyle, shadow, setShadow }: {
  montage: boolean; setMontage: (v: boolean) => void;
  dates: boolean; setDates: (v: boolean) => void;
  title: string; setTitle: (v: string) => void;
  style: ReelTextStyle; setStyle: (v: ReelTextStyle) => void;
  shadow: boolean; setShadow: (v: boolean) => void;
}) {
  const styles: [ReelTextStyle, string, string][] = [
    ["grotesk", "Clean", "font-sans"], ["mono", "Type", "font-mono uppercase"], ["serif", "Serif", "font-serif italic"],
  ];
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-x-4">
        <label className="flex min-h-[44px] items-center gap-2 text-sm"><input type="checkbox" checked={montage} onChange={e => setMontage(e.target.checked)} className="h-5 w-5 accent-white" data-testid="opt-montage" /> Opening montage</label>
        <label className="flex min-h-[44px] items-center gap-2 text-sm"><input type="checkbox" checked={dates} onChange={e => setDates(e.target.checked)} className="h-5 w-5 accent-white" data-testid="opt-dates" /> Date stamp</label>
        <label className="flex min-h-[44px] items-center gap-2 text-sm"><input type="checkbox" checked={shadow} onChange={e => setShadow(e.target.checked)} className="h-5 w-5 accent-white" /> Text shadow</label>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <input type="text" value={title} onChange={e => setTitle(e.target.value)} maxLength={48} placeholder="Title (optional)" aria-label="Film title"
          className="min-h-[44px] min-w-0 flex-1 rounded-full bg-white/10 px-4 text-sm placeholder:text-white/45" data-testid="opt-title" />
        <div className="flex rounded-full bg-white/10 p-1" role="radiogroup" aria-label="Text style">
          {styles.map(([v, l, cls]) => (
            <button key={v} type="button" role="radio" aria-checked={style === v} onClick={() => setStyle(v)}
              className={`min-h-[44px] rounded-full px-3 text-sm ${cls} ${style === v ? "bg-white text-black" : "hover:bg-white/10"}`}>{l}</button>
          ))}
        </div>
      </div>
    </div>
  );
}
