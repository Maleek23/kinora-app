import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { advance, haptic } from "@/lib/motion";

/**
 * First-run tour: four short steps through Kinora's loop. It docks in a
 * corner (above the tab bar on phones) and never blocks the page, so people
 * can ignore it and keep working. Shown once per browser; Skip, Done and
 * Escape all close it for good. Home can open it again.
 */
const KEY = "kinora.tour.v1";
export const tourSeen = {
  get(): boolean { try { return localStorage.getItem(KEY) === "done"; } catch { return true; } },
  set() { try { localStorage.setItem(KEY, "done"); } catch { /* per visit */ } },
  clear() { try { localStorage.removeItem(KEY); } catch { /* ignore */ } },
};

const STEPS: { title: string; body: string; art: "roll" | "dial" | "split" | "print" }[] = [
  { title: "Load a roll", body: "Import a photo, a clip or a DNG, or shoot one. Everything stays on this device.", art: "roll" },
  { title: "Turn the dial", body: "Pick a film look and watch it develop on your photo.", art: "dial" },
  { title: "Compare", body: "Drag the split, or press and hold the photo to see the original.", art: "split" },
  { title: "Print it", body: "Export the photo, a LUT for Resolve or CapCut, or a recipe card to share.", art: "print" },
];

export function Tour({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [i, setI] = useState(0);
  const card = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const returnTo = useRef<Element | null>(null);

  useEffect(() => {
    if (!open) return;
    setI(0);
    returnTo.current = document.activeElement;
    // Move focus into the tour without scrolling the page under it
    const t = setTimeout(() => card.current?.querySelector<HTMLButtonElement>("[data-tour-next]")?.focus({ preventScroll: true }), 50);
    return () => clearTimeout(t);
  }, [open]);

  const close = () => {
    tourSeen.set(); onClose();
    const r = returnTo.current as HTMLElement | null;
    if (r && document.contains(r)) r.focus?.({ preventScroll: true });
  };
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") close(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!open) return null;
  const s = STEPS[i], last = i === STEPS.length - 1;
  const next = () => {
    if (last) { haptic("done"); close(); return; }
    haptic("advance"); setI(i + 1);
    requestAnimationFrame(() => advance(body.current, 14));
  };
  return (
    <div ref={card} className="k-tour" role="dialog" aria-modal="false" aria-labelledby="k-tour-title" aria-describedby="k-tour-body" data-testid="tour">
      <button type="button" className="k-tour-x" onClick={close} aria-label="Skip tour" data-testid="tour-skip-x"><X className="h-4 w-4" aria-hidden /></button>
      <div ref={body} className="k-tour-body">
        <TourArt kind={s.art} />
        <p className="k-eyebrow" aria-hidden>Step {i + 1} of {STEPS.length}</p>
        <h2 id="k-tour-title" className="k-tour-title">{s.title}</h2>
        <p id="k-tour-body" className="k-tour-text">{s.body}</p>
      </div>
      <div className="k-tour-foot">
        <span className="k-tour-dots" aria-hidden>{STEPS.map((_, k) => <span key={k} className={k === i ? "on" : k < i ? "past" : ""} />)}</span>
        <button type="button" className="k-tour-skip" onClick={close} data-testid="tour-skip">Skip tour</button>
        <button type="button" className="k-btn" onClick={next} data-tour-next data-testid="tour-next">{last ? "Done" : "Next"}</button>
      </div>
    </div>
  );
}

/** Small CSS drawings of each step, in the film vocabulary (no images to load). */
function TourArt({ kind }: { kind: "roll" | "dial" | "split" | "print" }) {
  return (
    <div className={`k-tour-art art-${kind}`} aria-hidden>
      {kind === "roll" && <span className="k-tour-film">{[0, 1, 2, 3].map(k => <i key={k} />)}</span>}
      {kind === "dial" && <span className="k-tour-dial"><i /><b /></span>}
      {kind === "split" && <span className="k-tour-split"><i /><b /></span>}
      {kind === "print" && <span className="k-tour-print"><i /></span>}
    </div>
  );
}
