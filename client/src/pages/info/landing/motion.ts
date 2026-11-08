import { useEffect, useRef, useState } from "react";

/** True when the visitor asked for reduced motion (kept in sync). */
export function useReducedMotion(): boolean {
  const [r, setR] = useState(() => typeof window !== "undefined" && !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches);
  useEffect(() => {
    const mq = window.matchMedia?.("(prefers-reduced-motion: reduce)");
    if (!mq) return;
    const f = () => setR(mq.matches);
    mq.addEventListener("change", f);
    return () => mq.removeEventListener("change", f);
  }, []);
  return r;
}

/**
 * Eases a list of numbers toward a new target (charts moving between stocks).
 * Jumps straight there under reduced motion, or when the shape changes.
 */
export function useTween(target: number[], ms = 450): number[] {
  const reduce = useReducedMotion();
  const [v, setV] = useState(target);
  const cur = useRef(target);
  useEffect(() => {
    const from = cur.current;
    if (reduce || from.length !== target.length) { cur.current = target; setV(target); return; }
    let raf = 0;
    const t0 = performance.now();
    const step = (now: number) => {
      const t = Math.min(1, (now - t0) / ms);
      const e = 1 - Math.pow(1 - t, 3);
      const next = target.map((x, i) => from[i] + (x - from[i]) * e);
      cur.current = next; setV(next);
      if (t < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [target, ms, reduce]);
  // the point count changed: show the new points now, not the old-length array for a render
  return v.length === target.length ? v : target;
}

/** Becomes true once the element is within `margin` of the viewport (then stays true). */
export function useNear<T extends Element>(margin = "600px"): [React.RefObject<T>, boolean] {
  const ref = useRef<T>(null);
  const [near, setNear] = useState(false);
  useEffect(() => {
    if (near || !ref.current) return;
    if (typeof IntersectionObserver === "undefined") { setNear(true); return; }
    const io = new IntersectionObserver(es => { if (es.some(e => e.isIntersecting)) { setNear(true); io.disconnect(); } }, { rootMargin: margin });
    io.observe(ref.current);
    return () => io.disconnect();
  }, [near, margin]);
  return [ref, near];
}
