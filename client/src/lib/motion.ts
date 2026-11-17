import { useEffect, useState } from "react";

/**
 * Kinora's motion system: "darkroom physics". Every movement is something that
 * happens to film: a print developing, the transport advancing a frame, the
 * shutter, a dial's detent, the safelight. CSS holds the tokens
 * (--dur-develop, --ease-develop, ...); this module holds the Web Animations
 * API helpers, which the global reduced-motion CSS rule can't reach, so every
 * helper checks the preference itself and resolves at once when it's set.
 *
 * Only opacity and transform are animated (plus one small box-shadow on the
 * shutter), so the work stays on the compositor and off the WebGL bake.
 */

export const DUR = { state: 150, hover: 200, enter: 250, develop: 420, advance: 180, knock: 120 } as const;
export const EASE = {
  out: "cubic-bezier(.2,.8,.2,1)",
  develop: "cubic-bezier(.3,0,.2,1)",
  snap: "cubic-bezier(.34,1.56,.64,1)",
} as const;

const MQ = "(prefers-reduced-motion: reduce)";

/** True when the person asked for reduced motion (or a test forced it with data-reduce-motion). */
export function prefersReducedMotion(): boolean {
  if (typeof window === "undefined") return true;
  const d = document.documentElement.dataset;
  // data-motion="reduce" is the Reduce motion switch in Appearance; data-reduce-motion is for tests
  if (d.reduceMotion === "1" || d.motion === "reduce") return true;
  return !!window.matchMedia?.(MQ).matches;
}

/** Reduced-motion preference, kept in sync. */
export function useReducedMotion(): boolean {
  const [r, setR] = useState(prefersReducedMotion);
  useEffect(() => {
    const mq = window.matchMedia?.(MQ);
    if (!mq) return;
    const f = () => setR(prefersReducedMotion());
    mq.addEventListener("change", f);
    return () => mq.removeEventListener("change", f);
  }, []);
  return r;
}

/**
 * Plays keyframes on an element with WAAPI. Resolves straight away (and plays
 * nothing) under reduced motion or where WAAPI is missing. `will-change` is
 * set only while the animation runs.
 */
export function play(el: Element | null | undefined, keyframes: Keyframe[], opts: KeyframeAnimationOptions & { probe?: string } = {}): Promise<void> {
  if (!el || prefersReducedMotion() || typeof (el as HTMLElement).animate !== "function") return Promise.resolve();
  const h = el as HTMLElement;
  const props = new Set<string>();
  keyframes.forEach(k => Object.keys(k).forEach(p => { if (p === "opacity" || p === "transform") props.add(p); }));
  if (props.size) h.style.willChange = [...props].join(",");
  const stop = opts.probe ? frameProbe(opts.probe) : null;
  const a = h.animate(keyframes, { duration: DUR.enter, easing: EASE.out, fill: "none", ...opts });
  return a.finished.then(() => undefined, () => undefined).finally(() => { h.style.willChange = ""; stop?.(); });
}

/**
 * A print emerging in the tray: an overlay goes from the negative's orange
 * mask (or blank paper) to clear. The overlay covers the image at once, so a
 * slow LUT bake happens behind it, and the fade starts two frames later, once
 * the new image has been drawn, so the whole reveal is seen even on a slow phone.
 */
export function develop(overlay: Element | null | undefined, tone: "paper" | "negative" = "negative", probe = "develop"): Promise<void> {
  const el = overlay as HTMLElement | null | undefined;
  if (!el || prefersReducedMotion() || typeof el.animate !== "function") return Promise.resolve();
  el.getAnimations().forEach(a => a.cancel());
  el.dataset.tone = tone;
  el.style.opacity = "0.92";
  return new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => {
    el.style.opacity = "";
    play(el, [
      { opacity: 0.92 },
      { opacity: 0.62, offset: 0.35 },
      { opacity: 0 },
    ], { duration: DUR.develop, easing: EASE.develop, probe }).then(resolve);
  })));
}

/** The film transport moving one frame: a short slide in from the side. */
export function advance(el: Element | null | undefined, px = 10): Promise<void> {
  return play(el, [{ transform: `translateX(${px}px)`, opacity: 0.4 }, { transform: "translateX(0)", opacity: 1 }], { duration: DUR.advance });
}

/** A dial's detent: the index mark knocks a few pixels and settles. */
export function knock(el: Element | null | undefined): Promise<void> {
  return play(el, [{ transform: "translateY(0)" }, { transform: "translateY(3px)" }, { transform: "translateY(0)" }], { duration: DUR.knock, easing: EASE.snap, probe: "dial" });
}

/** Shutter blades: a ring closes to the centre and opens again. */
export function shutter(el: Element | null | undefined): Promise<void> {
  return play(el, [
    { opacity: 0, transform: "scale(1.15)" },
    { opacity: 1, transform: "scale(1)", offset: 0.45 },
    { opacity: 0, transform: "scale(1.15)" },
  ], { duration: 160, easing: "linear" });
}

export type HapticKind = "detent" | "shutter" | "advance" | "done" | "select" | "tick" | "impact" | "success" | "warning";
const PATTERN: Record<HapticKind, number | number[]> = {
  detent: 6, shutter: 14, advance: [8, 30, 8], done: [10, 40, 18],
  // the prototype's set (docs/design/prototype: HAPTIC)
  select: 6, tick: 3, impact: [10, 30, 10], success: [10, 60, 20], warning: [20, 50, 20, 50, 20],
};
/** In the iPhone app, Capacitor Haptics (Taptic Engine); loaded once, only there. */
type NativeHaptics = typeof import("@capacitor/haptics");
let native: Promise<NativeHaptics | null> | null = null;
function nativeHaptics(): Promise<NativeHaptics | null> {
  native ??= import("@capacitor/core")
    .then(({ Capacitor }) => (Capacitor.isNativePlatform() && Capacitor.isPluginAvailable("Haptics") ? import("@capacitor/haptics") : null))
    .catch(() => null);
  return native;
}
function tapticFor(h: NativeHaptics, kind: HapticKind | number | number[]) {
  const { Haptics, ImpactStyle, NotificationType } = h;
  switch (kind) {
    case "success": case "done": return Haptics.notification({ type: NotificationType.Success });
    case "warning": return Haptics.notification({ type: NotificationType.Warning });
    case "impact": case "shutter": return Haptics.impact({ style: ImpactStyle.Medium });
    case "select": case "detent": case "tick": return Haptics.selectionChanged();
    case "advance": return Haptics.impact({ style: ImpactStyle.Light });
    default: return Haptics.impact({ style: typeof kind === "number" && kind >= 12 ? ImpactStyle.Medium : ImpactStyle.Light });
  }
}

/**
 * A haptic where the device has one: the Taptic Engine in the iPhone app,
 * navigator.vibrate in Android browsers. iPhone Safari has neither, and the
 * visual cue carries the moment on its own. Silent when Sounds & haptics is
 * Off, and never before the person's first tap.
 */
export function haptic(kind: HapticKind | number | number[] = "detent") {
  try {
    if (typeof navigator === "undefined") return;
    if (localStorage.getItem("kinora.sound") === "off") return;
    const ua = (navigator as Navigator & { userActivation?: { hasBeenActive: boolean } }).userActivation;
    if (ua && !ua.hasBeenActive) return;
    void nativeHaptics().then((h) => {
      if (h) { void tapticFor(h, kind).catch(() => undefined); return; }
      if (typeof navigator.vibrate === "function") navigator.vibrate(typeof kind === "string" ? PATTERN[kind] : kind);
    });
  } catch { /* not allowed or not supported */ }
}

// ---------------------------------------------------------------- measuring

export interface FrameStats { name: string; frames: number; avg: number; p95: number; max: number; dur: number }
declare global { interface Window { __kinoraFrames?: FrameStats[] } }

/**
 * Starts a frame-time probe: performance marks plus rAF intervals until the
 * returned stop() runs. Results land on window.__kinoraFrames for tests.
 */
export function frameProbe(name: string): () => void {
  if (typeof performance === "undefined" || typeof requestAnimationFrame === "undefined") return () => {};
  const t0 = performance.now();
  try { performance.mark(`kinora:${name}:start`); } catch { /* ignore */ }
  const gaps: number[] = [];
  let last = t0, raf = 0, on = true;
  const loop = (t: number) => { gaps.push(t - last); last = t; if (on) raf = requestAnimationFrame(loop); };
  raf = requestAnimationFrame(loop);
  return () => {
    on = false; cancelAnimationFrame(raf);
    try { performance.mark(`kinora:${name}:end`); performance.measure(`kinora:${name}`, `kinora:${name}:start`, `kinora:${name}:end`); } catch { /* ignore */ }
    const g = (gaps.length > 1 ? gaps.slice(1) : gaps).sort((a, b) => a - b);
    if (!g.length) return;
    const stats: FrameStats = {
      name, frames: g.length,
      avg: g.reduce((a, b) => a + b, 0) / g.length,
      p95: g[Math.min(g.length - 1, Math.floor(g.length * 0.95))],
      max: g[g.length - 1], dur: performance.now() - t0,
    };
    (window.__kinoraFrames ??= []).push(stats);
  };
}
