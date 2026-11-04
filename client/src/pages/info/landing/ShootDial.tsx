import { useEffect, useRef, useState } from "react";
import { Picture } from "./Picture";
import { DIAL } from "../landing-data";
import { useReducedMotion } from "./motion";

/**
 * Shoot's look dial, as a toy: turn it (drag, scroll, arrow keys) and the
 * viewfinder changes stock. Each stop is a real Kinora render of the frame.
 */
export function ShootDial() {
  const [i, setI] = useState(0);
  const [shown, setShown] = useState<number[]>([0]); // pictures mounted so far (lazy)
  const dial = useRef<HTMLDivElement>(null);
  const drag = useRef<{ a: number; i: number } | null>(null);
  const reduce = useReducedMotion();
  const STEP = 360 / DIAL.length;

  const set = (n: number) => {
    const k = ((n % DIAL.length) + DIAL.length) % DIAL.length;
    if (k === i) return;
    setI(k);
    setShown(s => (s.includes(k) ? s : [...s, k]));
    try { navigator.vibrate?.(6); } catch { /* not allowed */ }
  };
  // Warm the other stops once the dial is in view
  useEffect(() => {
    const el = dial.current; if (!el || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(es => { if (es.some(e => e.isIntersecting)) { setShown(DIAL.map((_, k) => k)); io.disconnect(); } }, { rootMargin: "200px" });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  const angle = (e: React.PointerEvent) => {
    const r = dial.current!.getBoundingClientRect();
    return (Math.atan2(e.clientY - (r.top + r.height / 2), e.clientX - (r.left + r.width / 2)) * 180) / Math.PI;
  };
  const l = DIAL[i];

  return (
    <div className="kf-shoot-toy">
      <div className="kf-phone">
        <div className="kf-phone-screen">
          {DIAL.map((d, k) => shown.includes(k) && (
            <Picture key={d.id} name={`shoot-${d.id}`} sizes="(max-width: 640px) 70vw, 320px"
              alt={k === i ? `A man walking past canal houses, through ${d.name}` : ""}
              className={"kf-phone-pic" + (k === i ? " is-on" : "")} />
          ))}
          <div className="kf-phone-top kf-mono" aria-hidden><span>ROLL · 14 / 36</span><span>EV +⅓</span></div>
          <div className="kf-phone-look kf-mono" aria-hidden>{l.code}</div>
        </div>
      </div>
      <div className="kf-dial-wrap">
        <div
          ref={dial}
          className={"kf-dial" + (reduce ? " is-still" : "")}
          role="slider"
          tabIndex={0}
          aria-label="Look dial"
          aria-valuemin={1}
          aria-valuemax={DIAL.length}
          aria-valuenow={i + 1}
          aria-valuetext={l.name}
          data-testid="landing-dial"
          onKeyDown={e => {
            if (e.key === "ArrowRight" || e.key === "ArrowUp") { e.preventDefault(); set(i + 1); }
            if (e.key === "ArrowLeft" || e.key === "ArrowDown") { e.preventDefault(); set(i - 1); }
            if (e.key === "Home") { e.preventDefault(); set(0); }
            if (e.key === "End") { e.preventDefault(); set(DIAL.length - 1); }
          }}
          onWheel={e => { if (Math.abs(e.deltaY) > 4 && document.activeElement === dial.current) { e.preventDefault(); set(i + Math.sign(e.deltaY)); } }}
          onPointerDown={e => { (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); drag.current = { a: angle(e), i }; }}
          onPointerMove={e => {
            if (!drag.current) return;
            let d = angle(e) - drag.current.a; if (d > 180) d -= 360; if (d < -180) d += 360;
            set(drag.current.i + Math.round(d / STEP));
          }}
          onPointerUp={() => { drag.current = null; }}
          onPointerCancel={() => { drag.current = null; }}
        >
          <div className="kf-dial-face" style={{ transform: `rotate(${-i * STEP}deg)` }}>
            {DIAL.map((d, k) => (
              <span key={d.id} className={"kf-dial-mark" + (k === i ? " is-on" : "")} style={{ transform: `rotate(${k * STEP}deg) translateY(-74px)` }}>
                <span style={{ transform: `rotate(${-k * STEP + i * STEP}deg)` }}>{d.code}</span>
              </span>
            ))}
          </div>
          <span className="kf-dial-index" aria-hidden />
        </div>
        <p className="kf-dial-now"><b>{l.name}</b><span>{l.note}</span></p>
        <div className="kf-dial-steps" aria-hidden>
          {DIAL.map((d, k) => <button key={d.id} type="button" tabIndex={-1} className={k === i ? "is-on" : ""} onClick={() => set(k)}>{d.code}</button>)}
        </div>
      </div>
    </div>
  );
}
