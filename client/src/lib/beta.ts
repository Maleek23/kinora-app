import { queryClient } from "@/lib/queryClient";
import type { BetaStep } from "@shared/schema";

/**
 * Tick a beta first-run step on the server. Cheap and silent: the server
 * ignores accounts that aren't in the beta, failures are dropped, and each
 * step is sent at most once per page load.
 */
const sent = new Set<string>();
export function betaStep(step: BetaStep): void {
  if (sent.has(step)) return;
  sent.add(step);
  try {
    if ((window as Window & { __kinoraLocalApi?: boolean }).__kinoraLocalApi) return;
    void fetch("/api/beta/steps", { method: "POST", credentials: "include", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ step }) })
      .then(r => { if (r.ok) void queryClient.invalidateQueries({ queryKey: ["/api/beta/me"] }); })
      .catch(() => {});
  } catch { /* never break the app for a checklist tick */ }
}
