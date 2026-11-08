import { useRef, useState } from "react";

/** Shared Develop controls: sliders with filled tracks and double-tap reset, chips, groups. */
export function Slider({ label, value, onChange, min, max, step = 0.01, unit = "", defaultValue = 0, track, percent, digits = 2, disabled }: {
  label: string; value: number; onChange: (v: number) => void; min: number; max: number; step?: number;
  unit?: string; defaultValue?: number; track?: string; percent?: boolean; digits?: number; disabled?: boolean;
}) {
  const id = `lab-${label.toLowerCase().replace(/\W+/g, "-")}`;
  const shown = percent ? `${Math.round(value * 100)}%` : `${value > 0 && min < 0 ? "+" : ""}${value.toFixed(digits)}${unit}`;
  const [dragging, setDragging] = useState(false);
  const tap = useRef({ x: 0, last: 0 });
  // Filled track: from the slider's rest point to the value (centre-out for two-sided sliders)
  const pct = ((value - min) / (max - min)) * 100;
  const rest = ((Math.min(max, Math.max(min, defaultValue)) - min) / (max - min)) * 100;
  const fill = { "--from": `${Math.min(pct, rest)}%`, "--to": `${Math.max(pct, rest)}%` } as React.CSSProperties;
  return (
    <div className={`grid gap-1 ${disabled ? "pointer-events-none opacity-45" : ""}`} aria-disabled={disabled || undefined}>
      <div className="flex items-center justify-between">
        <label htmlFor={id} className="text-[13px] font-medium text-[var(--lab-fg)]">{label}</label>
        <button type="button" onClick={() => onChange(defaultValue)} aria-label={`Reset ${label}`} title="Reset"
          className="-my-1.5 -mr-2 min-h-[44px] min-w-[44px] rounded-full px-2 font-mono text-xs tabular-nums text-[var(--lab-muted)] transition-colors duration-150 hover:bg-[var(--lab-raised)] hover:text-[var(--lab-fg)]">{shown}</button>
      </div>
      <div className="relative">
        {dragging && (
          <span aria-hidden className="pointer-events-none absolute -top-7 z-10 -translate-x-1/2 rounded-full bg-[var(--lab-fg)] px-2 py-0.5 font-mono text-xs tabular-nums text-[var(--lab-bg)] shadow"
            style={{ left: `calc(${pct}% + ${(0.5 - pct / 100) * 26}px)` }}>{shown}</span>
        )}
        <input id={id} type="range" min={min} max={max} step={step} value={value} disabled={disabled}
          onChange={e => onChange(Number(e.target.value))}
          onPointerDown={e => { setDragging(true); tap.current.x = e.clientX; }}
          onPointerUp={e => {
            setDragging(false);
            // Double-tap (or double-click) resets; a drag doesn't count as a tap
            if (Math.abs(e.clientX - tap.current.x) > 6) { tap.current.last = 0; return; }
            const now = Date.now();
            if (now - tap.current.last < 320) { onChange(defaultValue); tap.current.last = 0; } else tap.current.last = now;
          }}
          onPointerCancel={() => setDragging(false)}
          onBlur={() => setDragging(false)}
          className="lab-range w-full"
          style={track ? ({ ...fill, "--lab-track": track } as React.CSSProperties) : fill} />
      </div>
    </div>
  );
}

export function Chip({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" onClick={onClick} aria-pressed={on}
      className={`min-h-[44px] rounded-full border px-4 text-sm transition-colors duration-150 ${on ? "border-[var(--lab-accent)] bg-[var(--lab-accent)] text-[var(--lab-accent-fg)]" : "border-[var(--lab-line)] text-[var(--lab-fg)] hover:border-[var(--lab-muted)]"}`}>
      {children}
    </button>
  );
}

export function Group({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="grid gap-3" aria-label={title}>
      <h3 className="text-xs font-medium uppercase tracking-[0.08em] text-[var(--lab-muted)]">{title}</h3>
      {children}
    </section>
  );
}

export function More({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <details className="group grid gap-3">
      <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 text-sm text-[var(--lab-muted)] hover:text-[var(--lab-fg)]">
        <span aria-hidden className="transition-transform group-open:rotate-90">›</span>{label}
      </summary>
      <div className="grid gap-4 pt-1">{children}</div>
    </details>
  );
}
