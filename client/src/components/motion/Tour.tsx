import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useLocation } from "wouter";
import { haptic, prefersReducedMotion } from "@/lib/motion";
import { onboarded } from "@/lib/firstrun";

/**
 * Coach marks (docs/design/prototype: Coach marks). A spotlight dims the
 * screen except one control, with a card that says what it does: 1 of n,
 * Back, Next, Skip. Escape skips, and arrow keys step while the card has focus.
 *
 * Tips never block the screen: a tap anywhere outside the card does what it
 * normally does and closes the tips. They also stay away while a menu or sheet
 * is open, and close if one opens.
 *
 * Each tour runs once by itself (Home after onboarding, Develop the first
 * time a photo is open); Me → Replay tips and Develop's menu run them again.
 * A step whose control isn't on screen (a narrow phone, a signed-out page)
 * is skipped rather than pointing at nothing.
 */

export type TourName = "home" | "develop";
interface Step { sel: string; t: string; d: string; pad?: number; round?: number }

export const TOURS: Record<TourName, Step[]> = {
  home: [
    { sel: '[data-testid="tab-create"] .dk-disc', t: "Create", d: "Edit a photo, shoot, or make a look. Press and hold for the camera.", pad: 6, round: 40 },
    { sel: '[data-testid="tab-looks"]', t: "Looks", d: "Every look, grouped by mood: night out, portraits, food and more. Make your own in Look Lab.", pad: 2 },
    { sel: '[data-testid="tab-library"]', t: "Library", d: "Everything you've made: photos, rolls, trips and exports.", pad: 2 },
    { sel: '[data-testid="home-continue"], [data-testid="home-first"]', t: "Pick up here", d: "Your last edit waits here. Tap to carry on where you left off.", pad: 6 },
    { sel: '[data-testid="tab-me"]', t: "Me", d: "Plan, style, settings and help. Replay these tips from Me.", pad: 2 },
  ],
  develop: [
    { sel: '[data-testid="look-strip"]', t: "Swipe looks", d: "Every thumbnail is a real Kinora render of your photo. Swipe, then tap one to try it.", pad: 4, round: 14 },
    { sel: '[data-testid="wheel-strength"]', t: "Strength wheel", d: "Drag the wheel to blend the look over your original.", pad: 4, round: 14 },
    { sel: '[data-testid="lab-hold"]', t: "Hold to compare", d: "Press and hold to see the original. Let go to see the look.", pad: 4 },
    { sel: '[data-testid="lab-export"]', t: "Export", d: "Save the photo, or take the look to CapCut or Resolve as a LUT.", pad: 3, round: 14 },
  ],
};

const KEY = "kinora.tours.v2";
const EVENT = "kinora:tour";

export const tours = {
  seen(name: TourName): boolean {
    try { return (JSON.parse(localStorage.getItem(KEY) || "[]") as string[]).includes(name); } catch { return true; }
  },
  mark(name: TourName) {
    try { const s = new Set(JSON.parse(localStorage.getItem(KEY) || "[]") as string[]); s.add(name); localStorage.setItem(KEY, JSON.stringify([...s])); } catch { /* per visit */ }
  },
  reset() { try { localStorage.removeItem(KEY); } catch { /* ignore */ } },
  start(name: TourName) { window.dispatchEvent(new CustomEvent(EVENT, { detail: name })); },
};

/** Automated browsers (tests, the smoke run) and ?notour never get a tour on their own. */
function autoAllowed(): boolean {
  if (typeof window === "undefined") return false;
  if ((navigator as Navigator & { webdriver?: boolean }).webdriver) return false;
  return !new URLSearchParams(window.location.search).has("notour");
}

/** A menu, sheet or full-screen panel has the screen. */
export const sheetOpen = () => document.body.hasAttribute("data-scroll-locked")
  || !!document.querySelector('[role="dialog"]:not([data-testid="tour"])');

/** Runs a tour once, a moment after `ready` turns true, if onboarding is done and it hasn't been seen. */
export function useAutoTour(name: TourName, ready: boolean, delay = 900) {
  useEffect(() => {
    if (!ready || !autoAllowed() || !onboarded() || tours.seen(name)) return;
    // Someone already tapping around doesn't need tips dropped on top of them: leave it for next time
    let busy = false;
    const touched = () => { busy = true; };
    window.addEventListener("pointerdown", touched, true);
    const t = setTimeout(() => { if (!busy && !sheetOpen() && !tours.seen(name)) tours.start(name); }, prefersReducedMotion() ? 200 : delay);
    return () => { clearTimeout(t); window.removeEventListener("pointerdown", touched, true); };
  }, [name, ready, delay]);
}

function visible(el: Element): boolean {
  const r = el.getBoundingClientRect();
  if (r.width < 2 || r.height < 2) return false;
  const cs = getComputedStyle(el);
  if (cs.visibility === "hidden" || cs.display === "none") return false;
  return (el as HTMLElement).offsetParent !== null || cs.position === "fixed";
}
const find = (sel: string) => [...document.querySelectorAll(sel)].find(visible) ?? null;

interface Box { x: number; y: number; w: number; h: number; r: number }

/** Mount once near the root. Listens for tours.start(name). */
export function TourHost() {
  const [name, setName] = useState<TourName | null>(null);
  const [i, setI] = useState(0);
  const [box, setBox] = useState<Box | null>(null);
  const [anim, setAnim] = useState(0);
  const card = useRef<HTMLDivElement>(null);
  const opener = useRef<Element | null>(null);

  const end = useCallback((done = false) => {
    if (name) tours.mark(name);
    if (done) haptic("success");
    setName(null); setBox(null);
    const o = opener.current as HTMLElement | null;
    if (o && document.contains(o) && card.current?.contains(document.activeElement)) o.focus?.({ preventScroll: true });
  }, [name]);

  useEffect(() => {
    const on = (e: Event) => {
      const n = (e as CustomEvent<TourName>).detail;
      if (!TOURS[n]) return;
      opener.current = document.activeElement;
      setName(n); setI(-1);
    };
    window.addEventListener(EVENT, on);
    return () => window.removeEventListener(EVENT, on);
  }, []);

  // Find the step's control, skipping steps whose control isn't on screen.
  const go = useCallback((from: number, dir: 1 | -1) => {
    if (!name) return;
    const steps = TOURS[name];
    for (let k = from; k >= 0 && k < steps.length; k += dir) {
      const el = find(steps[k].sel);
      if (!el) continue;
      const r0 = el.getBoundingClientRect();
      if (r0.top < 60 || r0.bottom > window.innerHeight - 20) el.scrollIntoView({ block: "center", behavior: prefersReducedMotion() ? "auto" : "smooth" });
      setI(k); setAnim((a) => a + 1); haptic("tick");
      return;
    }
    if (dir === 1) end(from > 0); // ran out of steps: finished (or nothing to show)
  }, [name, end]);

  useEffect(() => { if (name && i === -1) go(0, 1); }, [name, i, go]);

  // A tour belongs to the screen it started on: leaving the screen ends it.
  const [location] = useLocation();
  const startedAt = useRef(location);
  useEffect(() => { if (name) startedAt.current = location; }, [name]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (name && location !== startedAt.current) end(); }, [location]); // eslint-disable-line react-hooks/exhaustive-deps

  // Keep the spotlight on its control while the page scrolls, resizes or settles.
  useLayoutEffect(() => {
    if (!name || i < 0) return;
    const st = TOURS[name][i];
    let raf = 0, missing = 0;
    const measure = () => {
      if (sheetOpen()) { end(); return; }
      const el = find(st.sel);
      // Its control went away (a panel changed): don't leave a tip pointing at nothing
      if (!el) { setBox(null); if (++missing > 30) end(); return; }
      missing = 0;
      const r = el.getBoundingClientRect(), pd = st.pad ?? 8;
      const h = r.height + pd * 2;
      const b = { x: r.left - pd, y: r.top - pd, w: r.width + pd * 2, h, r: Math.min(h / 2, st.round ?? 22) };
      setBox((o) => (o && Math.abs(o.x - b.x) < .5 && Math.abs(o.y - b.y) < .5 && Math.abs(o.w - b.w) < .5 && Math.abs(o.h - b.h) < .5 ? o : b));
    };
    const loop = () => { measure(); raf = requestAnimationFrame(loop); };
    loop(); // follows smooth scrolling and layout shifts; cheap (one rect a frame)
    return () => cancelAnimationFrame(raf);
  }, [name, i, end]);

  // A tap outside the card goes through to the page and closes the tips
  useEffect(() => {
    if (!name) return;
    const on = (e: PointerEvent) => { if (!card.current?.contains(e.target as Node)) end(); };
    window.addEventListener("pointerdown", on, true);
    return () => window.removeEventListener("pointerdown", on, true);
  }, [name, end]);

  useEffect(() => {
    if (!name) return;
    const t = setTimeout(() => card.current?.querySelector<HTMLButtonElement>("[data-tour-next]")?.focus({ preventScroll: true }), 60);
    return () => clearTimeout(t);
  }, [name, i]);

  useEffect(() => {
    if (!name) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") { e.preventDefault(); end(); return; }
      if (!card.current?.contains(document.activeElement)) return;
      if (e.key === "ArrowRight") { e.preventDefault(); go(i + 1, 1); }
      else if (e.key === "ArrowLeft") { e.preventDefault(); if (i > 0) go(i - 1, -1); }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [name, i, go, end]);

  if (!name || i < 0) return null;
  const steps = TOURS[name], st = steps[i], n = steps.length, last = i === n - 1;
  const W = window.innerWidth, H = window.innerHeight;
  const cw = Math.min(320, W - 28);
  const cardStyle: React.CSSProperties = { width: cw };
  if (box) {
    cardStyle.left = Math.max(14, Math.min(W - cw - 14, box.x + box.w / 2 - cw / 2));
    if (box.y + box.h / 2 < H * 0.5) cardStyle.top = Math.min(H - 200, box.y + box.h + 14);
    else cardStyle.bottom = Math.max(14, H - box.y + 14);
  } else { cardStyle.left = (W - cw) / 2; cardStyle.bottom = 24; }

  return createPortal(
    <div className="dk-coach" role="dialog" aria-labelledby="dk-coach-t" aria-describedby="dk-coach-d" data-testid="tour">
      {box && <div className="dk-coach-hole" aria-hidden="true" style={{ left: box.x, top: box.y, width: box.w, height: box.h, borderRadius: box.r }} />}
      <div ref={card} key={anim} className="dk-coach-card dk-glass-hi" style={cardStyle}>
        <p className="dk-eyebrow-c">{i + 1}/{n} · Tips</p>
        <b id="dk-coach-t" className="dk-serif">{st.t}</b>
        <p id="dk-coach-d">{st.d}</p>
        <div className="dk-coach-act">
          <button type="button" className="dk-coach-skip" onClick={() => end()} data-testid="tour-skip">Skip</button>
          <span className="dk-coach-dots" aria-hidden="true">{steps.map((_, j) => <i key={j} className={j === i ? "on" : ""} />)}</span>
          {i > 0 && <button type="button" className="dk-coach-btn is-ghost" onClick={() => go(i - 1, -1)}>Back</button>}
          <button type="button" className="dk-coach-btn" onClick={() => (last ? end(true) : go(i + 1, 1))} data-tour-next data-testid="tour-next">{last ? "Done" : "Next"}</button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
