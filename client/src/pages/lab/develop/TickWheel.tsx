import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { haptic } from "@/lib/motion";

/**
 * The Darkroom scrub wheel (docs/design/prototype tools.js, "scrub wheel"):
 * a tape of ticks that slides under a fixed amber needle, with an LCD readout.
 * Drag sideways, scroll horizontally, or use the arrow keys; it snaps to the
 * default (a magnetic detent) and a double-tap resets. Values are in display
 * units; callers convert to engine parameters.
 */
export interface WheelSpec {
  min: number;
  max: number;
  step: number;
  /** Distance between minor ticks, in value units (default: step). */
  minor?: number;
  /** A major tick (with a label) every this many units. */
  majorEvery?: number;
  /** Discrete values instead of a range (push/pull stops, say). */
  values?: number[];
  /** Rest value: the detent, the double-tap reset and an amber zero tick. */
  def?: number;
  /** Tape length in px (wider = finer control). */
  len?: number;
  fmt?: (v: number) => string;
  lab?: (v: number) => string;
  /** Spoken unit, for screen readers. */
  unitText?: string;
}

export function TickWheel({
  label, unit, value, spec, onChange, disabled, testId,
}: {
  label: string;
  unit?: string;
  value: number;
  spec: WheelSpec;
  onChange: (v: number) => void;
  disabled?: boolean;
  testId?: string;
}) {
  const id = useId();
  const wh = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [settle, setSettle] = useState(false);
  const [flash, setFlash] = useState(0);
  const drag = useRef<{ x: number; p: number; id: number; moved: boolean } | null>(null);
  const lastTap = useRef(0);
  const justDragged = useRef(false);
  const len = spec.len ?? 440;
  const vals = spec.values;

  const pos = (v: number) => {
    if (vals) {
      let i = vals.indexOf(v);
      if (i < 0) i = vals.reduce((b, x, k) => (Math.abs(x - v) < Math.abs(vals[b] - v) ? k : b), 0);
      return i * (len / Math.max(1, vals.length - 1));
    }
    return ((v - spec.min) / (spec.max - spec.min)) * len;
  };
  const inv = (p: number) => {
    const q = Math.max(0, Math.min(len, p));
    if (vals) return vals[Math.round(q / (len / Math.max(1, vals.length - 1)))];
    const raw = spec.min + (q / len) * (spec.max - spec.min);
    const s = spec.step;
    return +Math.max(spec.min, Math.min(spec.max, Math.round(raw / s) * s)).toFixed(4);
  };
  const isMajor = (v: number) => (vals ? true : spec.majorEvery ? Math.abs(Math.round(v / spec.majorEvery) * spec.majorEvery - v) < 1e-6 : false);

  // Ticks are static for a spec, so build them once
  const ticks = useMemo(() => {
    const out: { v: number; x: number; major: boolean; zero: boolean }[] = [];
    if (vals) vals.forEach((v) => out.push({ v, x: pos(v), major: true, zero: spec.def === v }));
    else {
      const mi = spec.minor ?? spec.step, n = Math.round((spec.max - spec.min) / mi);
      for (let k = 0; k <= n; k++) {
        const v = +(spec.min + k * mi).toFixed(4);
        out.push({ v, x: pos(v), major: isMajor(v), zero: spec.def != null && Math.abs(v - spec.def) < 1e-6 && spec.min < spec.def });
      }
    }
    return out;
  }, [spec.min, spec.max, spec.step, spec.minor, spec.majorEvery, spec.def, len, vals?.join(",")]); // eslint-disable-line react-hooks/exhaustive-deps

  useLayoutEffect(() => {
    const el = wh.current; if (!el) return;
    const ro = new ResizeObserver(([e]) => setWidth(e.contentRect.width));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const shown = spec.fmt ? spec.fmt(value) : String(value);
  const center = (width || 360) / 2;
  const [live, setLive] = useState<number | null>(null); // tape position while dragging (smooth, between steps)
  const p = live ?? pos(value);

  const set = (v: number, detentHit = false) => {
    if (v === value) return;
    if (detentHit || isMajor(v)) { setFlash((f) => f + 1); haptic(detentHit ? 8 : 4); }
    onChange(v);
  };

  const settleNow = () => { setSettle(true); window.setTimeout(() => setSettle(false), 340); };

  useEffect(() => {
    const el = wh.current; if (!el) return;
    // Horizontal trackpad scroll moves the tape; vertical scroll still scrolls the panel
    let acc = 0;
    const onWheel = (e: WheelEvent) => {
      const d = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : 0;
      if (!d || disabled) return;
      e.preventDefault();
      acc += d;
      const v = inv(pos(value) + acc);
      if (v !== value) { acc = 0; set(v); }
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  });

  return (
    <div className={`dk-wl${disabled ? " is-off" : ""}`} data-testid={testId}>
      <div className="dk-wl-h">
        <span className="dk-wl-l" id={`${id}-l`}>{label}</span>
        <span className="dk-lcd" aria-hidden="true"><b key={flash} className={flash ? "dk-flash" : undefined}>{shown}</b><i>{unit ?? ""}</i></span>
      </div>
      <div
        ref={wh}
        className={`dk-wh${dragging ? " is-drag" : ""}`}
        role="slider"
        tabIndex={disabled ? -1 : 0}
        aria-labelledby={`${id}-l`}
        aria-disabled={disabled || undefined}
        aria-valuemin={vals ? vals[0] : spec.min}
        aria-valuemax={vals ? vals[vals.length - 1] : spec.max}
        aria-valuenow={value}
        aria-valuetext={`${shown} ${spec.unitText ?? unit ?? ""}`.trim()}
        onPointerDown={(e) => {
          if (disabled || e.button > 0) return;
          drag.current = { x: e.clientX, p: pos(value), id: e.pointerId, moved: false };
          try { wh.current?.setPointerCapture(e.pointerId); } catch { /* old browsers */ }
          setDragging(true);
        }}
        onPointerMove={(e) => {
          const d = drag.current;
          if (!d || e.pointerId !== d.id) return;
          const dx = e.clientX - d.x;
          if (Math.abs(dx) > 2) d.moved = true;
          let q = Math.max(0, Math.min(len, d.p - dx));
          let v = inv(q), detent = false;
          // Magnetic detent at the rest value
          if (spec.def != null && Math.abs(q - pos(spec.def)) < 7) { v = spec.def; q = pos(spec.def); detent = true; }
          setLive(q);
          set(v, detent && v !== value);
        }}
        onPointerUp={(e) => {
          const d = drag.current;
          if (!d || e.pointerId !== d.id) return;
          justDragged.current = d.moved;
          drag.current = null; setDragging(false); setLive(null); settleNow();
        }}
        onPointerCancel={() => { drag.current = null; setDragging(false); setLive(null); settleNow(); }}
        onClick={() => {
          if (justDragged.current) { justDragged.current = false; lastTap.current = 0; return; }
          const now = Date.now();
          if (now - lastTap.current < 320 && spec.def != null && value !== spec.def) { set(spec.def, true); settleNow(); lastTap.current = 0; return; }
          lastTap.current = now;
        }}
        onKeyDown={(e) => {
          if (disabled) return;
          const stepBy = (dir: number, big = false) => {
            e.preventDefault();
            let v: number;
            if (vals) { const i = Math.max(0, vals.indexOf(value)); v = vals[Math.max(0, Math.min(vals.length - 1, i + dir * (big ? 3 : 1)))]; }
            else v = +Math.max(spec.min, Math.min(spec.max, value + dir * spec.step * (big ? 10 : 1))).toFixed(4);
            set(v); settleNow();
          };
          if (e.key === "ArrowRight" || e.key === "ArrowUp") stepBy(1);
          else if (e.key === "ArrowLeft" || e.key === "ArrowDown") stepBy(-1);
          else if (e.key === "PageUp") stepBy(1, true);
          else if (e.key === "PageDown") stepBy(-1, true);
          else if (e.key === "Home") { e.preventDefault(); set(vals ? vals[0] : spec.min); }
          else if (e.key === "End") { e.preventDefault(); set(vals ? vals[vals.length - 1] : spec.max); }
          else if ((e.key === "Delete" || e.key === "Backspace" || e.key === "0") && spec.def != null) { e.preventDefault(); set(spec.def, true); }
        }}
      >
        <div className={`dk-wt${settle ? " is-settle" : ""}`} style={{ width: len, transform: `translateX(${(center - p).toFixed(1)}px)` }} aria-hidden="true">
          {ticks.map((t) => (
            <span key={t.v}>
              <span className={`dk-tk${t.major ? " is-mj" : ""}${t.zero ? " is-zero" : ""}`} style={{ left: t.x }} />
              {t.major && <span className="dk-tl" style={{ left: t.x }}>{spec.lab ? spec.lab(t.v) : t.v}</span>}
            </span>
          ))}
        </div>
        <span className="dk-nd" aria-hidden="true" />
      </div>
    </div>
  );
}

/** "+12", "−0.50": signed numbers with a real minus sign. */
export const signed = (v: number, digits = 0) => {
  const s = Math.abs(v).toFixed(digits);
  return v > 0 ? `+${s}` : v < 0 ? `−${s}` : (0).toFixed(digits);
};
