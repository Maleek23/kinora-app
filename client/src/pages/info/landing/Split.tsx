import { useCallback, useEffect, useRef, useState } from "react";

export type LoupeSources = () => Promise<{ before: CanvasImageSource; after: CanvasImageSource; w: number; h: number } | null>;

/**
 * Before/after split for the landing page, with a 100% loupe.
 *
 * Drag anywhere on the picture to move the divider (a finger has to move
 * sideways first, so a vertical swipe still scrolls), or focus the divider and
 * use the arrow keys, Home and End. With the loupe on, the lens shows the
 * picture at 100% (one image pixel per screen pixel) under the pointer, from
 * whichever side of the divider it is on; keyboard users move it with the
 * arrow keys once it has focus.
 */
export function Split({
  before, after, ratio, phoneRatio, focus = 0.5, beforeLabel, afterLabel, label, loupe, id, busy = false, onSplit,
}: {
  before: React.ReactNode;
  after: React.ReactNode;
  /** Natural width / height of the picture. */
  ratio: number;
  /** Crop to this aspect on narrow screens (object-fit: cover), keeping `focus` in view. */
  phoneRatio?: number;
  focus?: number;
  beforeLabel: string;
  afterLabel: string;
  /** Accessible name of the whole comparison. */
  label: string;
  loupe?: LoupeSources;
  id?: string;
  busy?: boolean;
  onSplit?: (pos: number) => void;
}) {
  const [pos, setPos] = useState(50);
  const [lensOn, setLensOn] = useState(false);
  const [lens, setLens] = useState<{ x: number; y: number } | null>(null);
  const [narrow, setNarrow] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const lensCanvas = useRef<HTMLCanvasElement>(null);
  const srcs = useRef<Awaited<ReturnType<LoupeSources>>>(null);
  const dragging = useRef(false);
  const start = useRef<number | null>(null);

  useEffect(() => {
    if (!phoneRatio) return;
    const mq = window.matchMedia("(max-width: 640px)");
    const f = () => setNarrow(mq.matches);
    f(); mq.addEventListener("change", f);
    return () => mq.removeEventListener("change", f);
  }, [phoneRatio]);
  const shown = narrow && phoneRatio ? phoneRatio : ratio;

  const setP = (v: number) => { const c = Math.min(100, Math.max(0, v)); setPos(c); onSplit?.(c); };
  const fromX = useCallback((x: number) => {
    const r = box.current?.getBoundingClientRect();
    if (!r || r.width === 0) return;
    setP(((x - r.left) / r.width) * 100);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // ---------------------------------------------------------------- loupe drawing
  const LENS = narrow ? 150 : 210;
  const draw = useCallback((x: number, y: number) => {
    const c = lensCanvas.current, b = box.current, s = srcs.current;
    if (!c || !b || !s) return;
    const W = b.clientWidth, H = b.clientHeight;
    // object-fit: cover mapping from box to image pixels
    const scale = Math.max(W / s.w, H / s.h);
    const offX = (W - s.w * scale) * focus, offY = (H - s.h * scale) / 2;
    const ix = (x - offX) / scale, iy = (y - offY) / scale;
    const dpr = Math.min(3, window.devicePixelRatio || 1);
    const n = Math.round(LENS * dpr);
    if (c.width !== n) { c.width = n; c.height = n; }
    const ctx = c.getContext("2d")!;
    ctx.imageSmoothingEnabled = false;
    ctx.fillStyle = "#000"; ctx.fillRect(0, 0, n, n);
    const src = (x / W) * 100 < pos ? s.before : s.after;
    ctx.drawImage(src, ix - n / 2, iy - n / 2, n, n, 0, 0, n, n);
  }, [LENS, focus, pos]);

  useEffect(() => { if (lens) draw(lens.x, lens.y); }, [lens, draw, busy]);

  const toggleLens = async () => {
    if (lensOn) { setLensOn(false); setLens(null); return; }
    setLensOn(true);
    srcs.current = loupe ? await loupe() : null;
    const b = box.current;
    if (b) setLens({ x: b.clientWidth * (pos > 40 ? 0.7 : 0.3) * 1, y: b.clientHeight * 0.45 });
  };
  // Refresh the loupe's sources when the pictures change (new frame, new render)
  useEffect(() => {
    if (!lensOn || !loupe) return;
    let live = true;
    loupe().then(s => { if (live) { srcs.current = s; if (lens) draw(lens.x, lens.y); } });
    return () => { live = false; };
  }, [loupe, busy]); // eslint-disable-line react-hooks/exhaustive-deps

  const lensFrom = (e: React.PointerEvent) => {
    const r = box.current!.getBoundingClientRect();
    setLens({ x: Math.min(r.width, Math.max(0, e.clientX - r.left)), y: Math.min(r.height, Math.max(0, e.clientY - r.top)) });
  };

  const key = (e: React.KeyboardEvent) => {
    const step = e.shiftKey ? 10 : 2;
    const next = e.key === "ArrowLeft" ? pos - step : e.key === "ArrowRight" ? pos + step
      : e.key === "Home" ? 0 : e.key === "End" ? 100 : null;
    if (next === null) return;
    e.preventDefault();
    setP(next);
  };
  const lensKey = (e: React.KeyboardEvent) => {
    if (!lens || !box.current) return;
    const d = e.shiftKey ? 60 : 16;
    const dx = e.key === "ArrowLeft" ? -d : e.key === "ArrowRight" ? d : 0;
    const dy = e.key === "ArrowUp" ? -d : e.key === "ArrowDown" ? d : 0;
    if (e.key === "Escape") { setLensOn(false); setLens(null); return; }
    if (!dx && !dy) return;
    e.preventDefault();
    setLens({ x: Math.min(box.current.clientWidth, Math.max(0, lens.x + dx)), y: Math.min(box.current.clientHeight, Math.max(0, lens.y + dy)) });
  };

  const fit = { objectPosition: `${Math.round(focus * 100)}% 50%` } as React.CSSProperties;

  return (
    <div className="kf-split-wrap" id={id}>
      <div
        ref={box}
        className={"kf-split" + (lensOn ? " is-loupe" : "") + (busy ? " is-busy" : "")}
        style={{ aspectRatio: `${shown}`, ["--fit" as string]: fit.objectPosition }}
        role="group"
        aria-label={label}
        onPointerDown={e => {
          if (lensOn) { lensFrom(e); (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); dragging.current = true; return; }
          start.current = e.clientX;
          dragging.current = e.pointerType !== "touch";
          if (dragging.current) { (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); fromX(e.clientX); }
        }}
        onPointerMove={e => {
          if (lensOn) { if (e.pointerType === "mouse" || dragging.current) lensFrom(e); return; }
          if (!dragging.current && start.current !== null && e.pointerType === "touch" && Math.abs(e.clientX - start.current) > 6) {
            dragging.current = true; (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
          }
          if (dragging.current) fromX(e.clientX);
        }}
        onPointerUp={e => {
          if (!lensOn && !dragging.current && e.pointerType === "touch" && start.current !== null) fromX(e.clientX);
          dragging.current = false; start.current = null;
        }}
        onPointerCancel={() => { dragging.current = false; start.current = null; }}
      >
        <div className="kf-split-after">{after}</div>
        <div className="kf-split-before" style={{ clipPath: `inset(0 ${100 - pos}% 0 0)` }} aria-hidden>{before}</div>
        <span className="kf-split-tag is-left" aria-hidden style={{ opacity: pos < 14 ? 0 : 1 }}>{beforeLabel}</span>
        <span className="kf-split-tag is-right" aria-hidden style={{ opacity: pos > 86 ? 0 : 1 }}>{afterLabel}</span>
        <div
          className="kf-split-handle"
          style={{ left: `${pos}%` }}
          role="slider"
          tabIndex={0}
          aria-label={`Divider between ${beforeLabel} and ${afterLabel}`}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(pos)}
          aria-valuetext={`${Math.round(pos)}% ${beforeLabel}`}
          onKeyDown={key}
        >
          <span className="kf-split-grip" aria-hidden>
            <svg viewBox="0 0 20 12" width="18" height="11"><path d="M6 1 1 6l5 5M14 1l5 5-5 5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg>
          </span>
        </div>
        {lensOn && lens && (
          <div
            className="kf-lens"
            style={{ width: LENS, height: LENS, transform: `translate(${lens.x - LENS / 2}px, ${lens.y - LENS / 2}px)` }}
            tabIndex={0}
            role="img"
            aria-label={`Loupe at 100%, on the ${(lens.x / (box.current?.clientWidth || 1)) * 100 < pos ? beforeLabel : afterLabel} side. Arrow keys move it, Escape closes it.`}
            onKeyDown={lensKey}
          >
            <canvas ref={lensCanvas} />
            <span className="kf-lens-tag" aria-hidden>100%</span>
          </div>
        )}
      </div>
      {loupe && (
        <button type="button" className={"kf-loupe-btn" + (lensOn ? " is-on" : "")} aria-pressed={lensOn} onClick={toggleLens} data-testid="landing-loupe">
          <svg viewBox="0 0 20 20" width="16" height="16" aria-hidden><circle cx="8.5" cy="8.5" r="5.5" fill="none" stroke="currentColor" strokeWidth="1.6" /><path d="m12.6 12.6 4.6 4.6" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /></svg>
          {lensOn ? "Loupe on · 100%" : "Loupe 100%"}
        </button>
      )}
    </div>
  );
}
