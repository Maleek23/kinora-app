import { useEffect, useRef } from "react";
import { tick, type MeterReading } from "@/lib/lab/shoot";
import { knock } from "@/lib/motion";

/**
 * Tactile camera controls: snap-scrolling dials with detents (a tick on each
 * step), and a small light meter. Both cameras use these.
 */

type DialItem = { id: string; label: string; thumb?: string };

/**
 * A horizontal wheel that snaps one item to the centre. Scroll, swipe or use
 * the arrow keys; the centred item is the value.
 */
function Dial({ items, value, onChange, label, itemWidth, render, testId }: {
  items: DialItem[]; value: string; onChange: (id: string) => void; label: string; itemWidth: number;
  render: (it: DialItem, active: boolean) => React.ReactNode; testId?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const settling = useRef<number | null>(null);
  const last = useRef(value);
  const programmatic = useRef(false);
  const mark = useRef<HTMLSpanElement>(null);
  // A detent: the haptic tick plus the index mark knocking, so it's felt on phones and seen everywhere
  const detent = () => { tick(); knock(mark.current); };

  // Keep the selected item centred when the value changes from outside. Keyed on the
  // item ids (not the array, which is new on every camera render) and skipped while
  // a swipe is settling, or it pulled the wheel back to the old look mid-swipe.
  const ids = items.map(it => it.id).join("|");
  useEffect(() => {
    const el = ref.current; if (!el || settling.current) return;
    const i = items.findIndex(it => it.id === value); if (i < 0) return;
    const target = i * itemWidth;
    if (Math.abs(el.scrollLeft - target) > 2) { programmatic.current = true; el.scrollTo({ left: target, behavior: "smooth" }); setTimeout(() => { programmatic.current = false; }, 350); }
    last.current = value;
  }, [value, ids, itemWidth]); // eslint-disable-line react-hooks/exhaustive-deps

  const onScroll = () => {
    const el = ref.current; if (!el || programmatic.current) return;
    const i = Math.max(0, Math.min(items.length - 1, Math.round(el.scrollLeft / itemWidth)));
    const id = items[i]?.id;
    if (id && id !== last.current) { last.current = id; detent(); }
    if (settling.current) clearTimeout(settling.current);
    settling.current = window.setTimeout(() => { settling.current = null; if (id && id !== value) onChange(id); }, 90);
  };

  const step = (d: number) => {
    const i = items.findIndex(it => it.id === value);
    const n = items[Math.max(0, Math.min(items.length - 1, i + d))];
    if (n && n.id !== value) { detent(); onChange(n.id); }
  };

  return (
    <div className="relative" role="listbox" aria-label={label} tabIndex={0} data-testid={testId}
      onKeyDown={e => { if (e.key === "ArrowRight") { e.preventDefault(); step(1); } else if (e.key === "ArrowLeft") { e.preventDefault(); step(-1); } }}>
      <div ref={ref} onScroll={onScroll} className="no-scrollbar flex snap-x snap-mandatory overflow-x-auto"
        style={{ paddingInline: `calc(50% - ${itemWidth / 2}px)`, scrollbarWidth: "none" }}>
        {items.map(it => (
          <button key={it.id} type="button" role="option" aria-selected={it.id === value} onClick={() => { if (it.id !== value) { detent(); onChange(it.id); } }}
            className="flex min-h-0 shrink-0 snap-center flex-col items-center justify-center" style={{ width: itemWidth }}>
            {render(it, it.id === value)}
          </button>
        ))}
      </div>
      {/* centre index mark */}
      <span className="pointer-events-none absolute left-1/2 top-0 -ml-px" aria-hidden><span ref={mark} className="k-dial-mark block h-2 w-[2px] rounded" /></span>
    </div>
  );
}

export function LookDial({ looks, value, onChange }: { looks: DialItem[]; value: string; onChange: (id: string) => void }) {
  return (
    <Dial items={looks} value={value} onChange={onChange} label="Look dial" itemWidth={58} testId="look-dial"
      render={(it, active) => (
        <span className="flex flex-col items-center gap-0.5 pt-1">
          {it.thumb
            ? <img src={it.thumb} alt="" draggable={false} className={`h-9 w-9 rounded-full object-cover transition-all duration-150 ${active ? "ring-[1.5px] ring-white" : "opacity-60 scale-90"}`} />
            : <span className={`h-9 w-9 rounded-full bg-white/15 ${active ? "ring-[1.5px] ring-white" : "opacity-60 scale-90"}`} aria-hidden />}
          <span className={`max-w-[56px] truncate text-[10px] leading-tight ${active ? "text-white" : "text-white/50"}`}>{it.label}</span>
        </span>
      )} />
  );
}

/** −2 … +2 stops in thirds. */
export const EV_STEPS = Array.from({ length: 13 }, (_, i) => Math.round((-2 + i / 3) * 1000) / 1000);
const evLabel = (v: number) => {
  if (Math.abs(v) < 1e-6) return "0";
  const thirds = Math.round(Math.abs(v) * 3), whole = Math.floor(thirds / 3), rest = thirds % 3;
  return `${v > 0 ? "+" : "−"}${whole ? whole : ""}${rest ? `${whole ? " " : ""}${rest}/3` : ""}`;
};

export function ExposureDial({ value, onChange }: { value: number; onChange: (v: number) => void }) {
  const items = EV_STEPS.map(v => ({ id: String(v), label: evLabel(v) }));
  const nearest = EV_STEPS.reduce((a, b) => (Math.abs(b - value) < Math.abs(a - value) ? b : a), 0);
  return (
    <Dial items={items} value={String(nearest)} onChange={id => onChange(Number(id))} label="Exposure compensation" itemWidth={30} testId="ev-dial"
      render={(it, active) => (
        <span className="flex h-[30px] flex-col items-center justify-end gap-0.5">
          <span className={`w-px rounded bg-white ${Number(it.id) % 1 === 0 ? "h-2.5" : "h-1.5 opacity-50"}`} aria-hidden />
          <span className={`whitespace-nowrap font-mono text-[9.5px] leading-none tabular-nums ${active ? "text-white" : "text-white/45"}`}>
            {active || Number(it.id) % 1 === 0 ? it.label : "\u00a0"}
          </span>
        </span>
      )} />
  );
}

/** Averaging meter: needle from −3 to +3 stops, clipping warning, zone of the tapped point. */
export function LightMeter({ reading }: { reading: MeterReading | null }) {
  if (!reading) return null;
  const s = Math.max(-3, Math.min(3, reading.stops));
  const pct = ((s + 3) / 6) * 100;
  const verdict = Math.abs(reading.stops) < 0.34 ? "Good" : reading.stops > 0 ? `Over ${reading.stops.toFixed(1)}` : `Under ${Math.abs(reading.stops).toFixed(1)}`;
  return (
    <div className="glass flex h-7 items-center gap-2 rounded-full px-2.5 text-[10.5px]" role="status" aria-label={`Light meter: ${verdict} stops${reading.zone != null ? `, metered point zone ${reading.zone}` : ""}`} data-testid="light-meter">
      <span className="relative h-1.5 w-14 rounded-full bg-gradient-to-r from-sky-400/70 via-white/80 to-amber-300/80" aria-hidden>
        <span className="absolute top-1/2 h-3 w-[2px] -translate-y-1/2 rounded bg-white shadow" style={{ left: `calc(${pct}% - 1.5px)` }} />
      </span>
      <span className="font-mono tabular-nums">{verdict}</span>
      {reading.zone != null && <span className="font-mono tabular-nums text-white/75">Zone {["0", "I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X"][reading.zone]}</span>}
      {reading.clipped > 0.01 && <span className="text-amber-300">Clipping {Math.round(reading.clipped * 100)}%</span>}
    </div>
  );
}

export type ShootMode = "photo" | "roll" | "reel";

export function ModeSwitch({ value, onChange, modes = ["photo", "roll", "reel"], disabled }: {
  value: ShootMode; onChange: (m: ShootMode) => void; modes?: ShootMode[]; disabled?: boolean;
}) {
  const label: Record<ShootMode, string> = { photo: "Photo", roll: "Roll", reel: "Reel" };
  return (
    <div className="glass flex rounded-full p-0.5" role="radiogroup" aria-label="Shoot mode">
      {modes.map(m => (
        <button key={m} type="button" role="radio" aria-checked={value === m} disabled={disabled} data-testid={`mode-${m}`}
          onClick={() => { if (m !== value) { tick(true); onChange(m); } }}
          className={`min-h-[32px] rounded-full px-3 text-[12px] font-medium transition-colors duration-150 ${value === m ? "bg-white text-black" : "text-white/80 hover:bg-white/10"}`}>{label[m]}</button>
      ))}
    </div>
  );
}
