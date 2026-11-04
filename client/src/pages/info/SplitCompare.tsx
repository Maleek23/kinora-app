import { useCallback, useRef, useState } from "react";

/**
 * Draggable before/after split for pre-rendered stills. Drag anywhere on the
 * picture (mouse, pen or touch; vertical page scrolling still works), or focus
 * it and use the arrow keys, Home and End.
 */
export function SplitCompare({
  before, after, alt, ratio, beforeLabel, afterLabel, priority = false, id, focus = 0.5, tall = false,
}: {
  before: string;
  after: string;
  alt: string;
  /** CSS aspect-ratio, e.g. "1440 / 600" — reserves the space so nothing shifts. */
  ratio: string;
  beforeLabel: string;
  afterLabel: string;
  priority?: boolean;
  id?: string;
  /** Where the subject sits across the frame (0..1); keeps it in view when phones crop taller. */
  focus?: number;
  /** Crop to 4:3 on phones. */
  tall?: boolean;
}) {
  const [pos, setPos] = useState(50);
  const box = useRef<HTMLDivElement>(null);
  const dragging = useRef(false);
  const start = useRef<number | null>(null);

  const fromX = useCallback((x: number) => {
    const r = box.current?.getBoundingClientRect();
    if (!r || r.width === 0) return;
    setPos(Math.min(100, Math.max(0, ((x - r.left) / r.width) * 100)));
  }, []);

  const key = (e: React.KeyboardEvent) => {
    const step = e.shiftKey ? 10 : 2;
    const next = e.key === "ArrowLeft" ? pos - step : e.key === "ArrowRight" ? pos + step
      : e.key === "Home" ? 0 : e.key === "End" ? 100 : null;
    if (next === null) return;
    e.preventDefault();
    setPos(Math.min(100, Math.max(0, next)));
  };

  const load = priority ? { fetchPriority: "high" as const } : { loading: "lazy" as const };
  const fit = { objectPosition: `${Math.round(focus * 100)}% 50%` };

  return (
    <div
      ref={box}
      className={tall ? "kn-split is-tall" : "kn-split"}
      style={{ aspectRatio: ratio }}
      id={id}
      onPointerDown={e => {
        // Mouse and pen jump straight to the pointer; a finger has to move sideways
        // first, so a vertical swipe over the picture still scrolls the page.
        start.current = e.clientX;
        dragging.current = e.pointerType !== "touch";
        if (dragging.current) { (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); fromX(e.clientX); }
      }}
      onPointerMove={e => {
        if (!dragging.current && start.current !== null && e.pointerType === "touch" && Math.abs(e.clientX - start.current) > 6) {
          dragging.current = true; (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
        }
        if (dragging.current) fromX(e.clientX);
      }}
      onPointerUp={e => { if (!dragging.current && e.pointerType === "touch" && start.current !== null) fromX(e.clientX); dragging.current = false; start.current = null; }}
      onPointerCancel={() => { dragging.current = false; start.current = null; }}
    >
      <img src={after} alt={alt} draggable={false} decoding="async" style={fit} {...load} />
      <div className="kn-split-before" style={{ clipPath: `inset(0 ${100 - pos}% 0 0)` }} aria-hidden>
        <img src={before} alt="" draggable={false} decoding="async" style={fit} {...load} />
      </div>
      <span className="kn-split-tag is-left" aria-hidden style={{ opacity: pos < 12 ? 0 : 1 }}>{beforeLabel}</span>
      <span className="kn-split-tag is-right" aria-hidden style={{ opacity: pos > 88 ? 0 : 1 }}>{afterLabel}</span>
      <div
        className="kn-split-handle"
        style={{ left: `${pos}%` }}
        role="slider"
        tabIndex={0}
        aria-label={`${beforeLabel} and ${afterLabel} divider`}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(pos)}
        aria-valuetext={`${Math.round(pos)}% ${beforeLabel}`}
        onKeyDown={key}
      >
        <span className="kn-split-grip" aria-hidden>
          <svg viewBox="0 0 20 12" width="20" height="12"><path d="M6 1 1 6l5 5M14 1l5 5-5 5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg>
        </span>
      </div>
    </div>
  );
}
