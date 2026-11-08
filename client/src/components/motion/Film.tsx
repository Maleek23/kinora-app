import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { advance, develop, haptic, prefersReducedMotion } from "@/lib/motion";

/**
 * Film-native pieces shared across the app: a skeleton shaped like a frame,
 * a develop overlay, an export progress strip, and a frame counter. All follow
 * lib/motion (reduced motion skips the movement, never the state).
 */

/** Loading placeholder shaped like a film frame: sprockets above and below, an edge number. */
export function FrameSkeleton({ edge, className = "" }: { edge?: string | number; className?: string }) {
  return <span className={`k-frame-skel ${className}`} data-edge={edge ?? ""} aria-hidden />;
}

/**
 * Develops its children in: when `trigger` changes (a new look, a new image),
 * an overlay goes from the negative's orange mask (or blank paper) to clear
 * over ~420 ms. Opacity only, pointer-events none.
 */
export function DevelopIn({ trigger, tone = "negative", className = "", children, probe }: {
  trigger: unknown; tone?: "negative" | "paper"; className?: string; children: React.ReactNode; probe?: string;
}) {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (trigger == null || trigger === false) return;
    develop(ref.current, tone, probe);
  }, [trigger]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <span className={`k-develop-host ${className}`}>
      {children}
      <span ref={ref} className="k-develop" aria-hidden />
    </span>
  );
}

/**
 * Export progress as a strip of film: frames expose left to right. With no
 * progress figure (`value` null) the transport runs instead. Done advances the
 * strip one frame and gives a haptic.
 */
export function FilmStripProgress({ value, label, done, frames = 12, testId = "export-strip" }: {
  value: number | null; label: string; done?: boolean; frames?: number; testId?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const pct = value == null ? null : Math.max(0, Math.min(1, value));
  const lit = pct == null ? 0 : Math.round(pct * frames);
  useEffect(() => { if (done) { haptic("done"); advance(ref.current, -14); } }, [done]);
  // Keep the strip in view inside a scrolling sheet
  useEffect(() => { ref.current?.scrollIntoView?.({ block: "nearest", behavior: prefersReducedMotion() ? "auto" : "smooth" }); }, []);
  const text = done ? `${label}: done` : pct == null ? `${label}…` : `${label}: frame ${Math.max(1, Math.min(frames, lit + 1))} of ${frames} · ${Math.round(pct * 100)}%`;
  return (
    <div className="k-strip-wrap" data-testid={testId}>
      <div ref={ref} className={`k-strip ${pct == null && !done ? "is-running" : ""} ${done ? "is-done" : ""}`}
        role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100}
        aria-valuenow={done ? 100 : pct == null ? undefined : Math.round(pct * 100)} aria-valuetext={text}>
        <div className="k-strip-track">
          {Array.from({ length: frames }, (_, i) => (
            <span key={i} className={`k-strip-frame ${done || i < lit ? "on" : ""} ${!done && pct != null && i === lit ? "now" : ""}`} />
          ))}
        </div>
      </div>
      <p className="k-strip-text" aria-hidden>{text}</p>
    </div>
  );
}

/** The frame counter: a mono number that advances (slides) each time it goes up. */
export function FrameCounter({ n, total, label = "Frame", className = "", testId }: { n: number; total?: number; label?: string; className?: string; testId?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const prev = useRef(n);
  useLayoutEffect(() => {
    if (n > prev.current) advance(ref.current, 10);
    prev.current = n;
  }, [n]);
  return (
    <span className={`k-counter ${className}`} data-testid={testId} aria-live="polite" aria-label={total ? `${n} of ${total} frames` : `${n} frame${n === 1 ? "" : "s"} this session`}>
      <span className="k-counter-label" aria-hidden>{label}</span>
      <span ref={ref} className="k-counter-n" aria-hidden>{String(n).padStart(2, "0")}{total ? <small>/{total}</small> : null}</span>
    </span>
  );
}

/** Tracks a busy flag and reports a short "done" pulse when it ends. */
export function useDonePulse(busy: boolean, ms = 1600): boolean {
  const [done, setDone] = useState(false);
  const was = useRef(busy);
  useEffect(() => {
    if (was.current && !busy) { setDone(true); const t = setTimeout(() => setDone(false), ms); was.current = busy; return () => clearTimeout(t); }
    was.current = busy;
  }, [busy, ms]);
  return done;
}
