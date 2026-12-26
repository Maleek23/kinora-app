import { useEffect, useState } from "react";
import { useLocation } from "wouter";
import { Share, X } from "lucide-react";
import { exportedBefore } from "@/lib/onboarding";
import { track } from "@/lib/analytics";

const SEEN = "kinora.onb.prompt";
function seen() { try { return localStorage.getItem(SEEN) === "1"; } catch { return false; } }
function markSeen() { try { localStorage.setItem(SEEN, "1"); } catch { /* memory only */ } }

/** The Lab editor's own Export button (it opens the Export sheet). */
const exportButton = () => document.querySelector<HTMLButtonElement>('[data-testid="lab-export"]');

/**
 * Activation step 2: when a look first goes on a photo in Develop, the develop
 * reveal plays; as it ends, a small card says "now export it" and opens the
 * editor's Export sheet. Once per browser, never after an export, and it goes
 * away on export, with the next tap elsewhere, or after a few seconds. It sits
 * under the top bar, so it never covers the looks or the Export screen. Mounted once in App and
 * driven by lib/onboarding's events, so the Lab needs no changes for it.
 */
export function ExportNudge() {
  const [location] = useLocation();
  const [show, setShow] = useState(false);

  useEffect(() => {
    let timer: number | undefined;
    const onStep = (e: Event) => {
      const name = (e as CustomEvent<string>).detail;
      if (name === "first_export") { window.clearTimeout(timer); setShow(false); return; }
      if (name !== "first_look_applied" || seen() || exportedBefore()) return;
      window.clearTimeout(timer);
      // Wait for the develop reveal to finish before speaking up.
      timer = window.setTimeout(() => {
        if (seen() || exportedBefore() || !exportButton() || document.querySelector('[role="dialog"]')) return;
        markSeen();
        setShow(true);
        track("export_prompt_view", { once: true });
      }, 1600);
    };
    window.addEventListener("kinora:step", onStep);
    return () => { window.removeEventListener("kinora:step", onStep); window.clearTimeout(timer); };
  }, []);
  useEffect(() => {
    if (!show) return;
    const off = () => setShow(false);
    const t = window.setTimeout(off, 8000);
    const tap = (e: PointerEvent) => { if (!(e.target as Element).closest?.('[data-testid="export-nudge"]')) off(); };
    window.addEventListener("pointerdown", tap, true);
    return () => { window.clearTimeout(t); window.removeEventListener("pointerdown", tap, true); };
  }, [show]);
  // Leaving Develop closes it.
  useEffect(() => { if (!location.startsWith("/lab")) setShow(false); }, [location]);

  if (!show) return null;
  return (
    <div role="status" data-testid="export-nudge"
      className="fixed inset-x-3 top-[calc(env(safe-area-inset-top)_+_72px)] z-[60] mx-auto flex max-w-md items-center gap-3 rounded-2xl border px-4 py-3 shadow-lg"
      style={{ background: "var(--dr-raised, hsl(var(--card)))", borderColor: "var(--dr-line, hsl(var(--border)))", color: "var(--dr-fg, inherit)" }}>
      <span className="min-w-0 flex-1 text-sm">
        <b className="block font-medium">Developed. Now export it.</b>
        <span className="block text-xs opacity-75">Save the photo, or take the look to your editor as a LUT.</span>
      </span>
      <button type="button" className="k-btn shrink-0" data-testid="export-nudge-go"
        onClick={() => { track("export_prompt_click"); setShow(false); exportButton()?.click(); }}>
        <Share className="h-4 w-4" aria-hidden /> Export
      </button>
      <button type="button" aria-label="Close" className="-mr-2 flex h-11 w-11 shrink-0 items-center justify-center opacity-70" onClick={() => setShow(false)}>
        <X className="h-4 w-4" aria-hidden />
      </button>
    </div>
  );
}
