import { queryClient } from "@/lib/queryClient";
import { isPreviewBuild, track } from "@/lib/analytics";

/**
 * Activation: apply a first look to your own photo, then export it.
 *
 * lib/analytics fires a "kinora:step" window event for first_look_applied and
 * first_export. Here those become:
 *  - local flags (this browser has applied a look / exported), for the Lab's
 *    export prompt and the Getting started checklist when signed out;
 *  - for a signed-in account, POST /api/progress, which ticks the checklist on
 *    every device, schedules the "no export yet" email nudge, and credits the
 *    step to the account's channel in /admin.
 * Exports also raise "kinora:exported", which opens the Plans sheet (see
 * components/onboarding/PostExportPlans).
 */
export type Step = "look" | "export";
const KEY = { look: "kinora.onb.look", export: "kinora.onb.export" } as const;
const sentThisLoad = new Set<Step>();

function flag(k: string): boolean { try { return localStorage.getItem(k) === "1"; } catch { return false; } }
function setFlag(k: string) { try { localStorage.setItem(k, "1"); } catch { /* memory only */ } }

export const lookedBefore = () => flag(KEY.look);
export const exportedBefore = () => flag(KEY.export);

const signedIn = () => !!queryClient.getQueryData<{ id?: number } | null>(["/api/user"])?.id;

function report(step: Step) {
  if (isPreviewBuild() || !signedIn() || sentThisLoad.has(step)) return;
  sentThisLoad.add(step);
  void fetch("/api/progress", { method: "POST", credentials: "include", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ step }) })
    .then(r => { if (r.ok) void queryClient.invalidateQueries({ queryKey: ["/api/progress"] }); })
    .catch(() => { sentThisLoad.delete(step); });
}

let installed = false;
export function installOnboarding() {
  if (installed || typeof window === "undefined") return;
  installed = true;
  window.addEventListener("kinora:step", (e) => {
    const name = (e as CustomEvent<string>).detail;
    if (name === "first_look_applied") { setFlag(KEY.look); report("look"); }
    if (name === "first_export") {
      const first = !exportedBefore();
      setFlag(KEY.export);
      report("export");
      window.dispatchEvent(new CustomEvent("kinora:exported", { detail: { first } }));
    }
  });
}

/** After signing in on a browser that already applied a look or exported, send those ticks to the account. */
export function syncLocalProgress() {
  if (lookedBefore()) report("look");
  if (exportedBefore()) report("export");
}

export const trackOnce = (name: "export_prompt_view") => track(name, { once: true });
