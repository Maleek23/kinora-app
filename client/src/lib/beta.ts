import { queryClient } from "@/lib/queryClient";
import type { BetaStep } from "@shared/schema";

/**
 * Tick a beta first-run step on the server. Silent and cheap: only sent for a
 * signed-in beta member (per the cached /api/user), at most once per step per
 * page load, and failures are dropped.
 */
const sent = new Set<string>();
export function betaStep(step: BetaStep): void {
  try {
    if ((window as Window & { __kinoraLocalApi?: boolean }).__kinoraLocalApi) return;
    const user = queryClient.getQueryData<{ beta?: boolean } | null>(["/api/user"]);
    if (!user?.beta || sent.has(step)) return;
    sent.add(step);
    void fetch("/api/beta/steps", { method: "POST", credentials: "include", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ step }) })
      .then(r => { if (r.ok) void queryClient.invalidateQueries({ queryKey: ["/api/beta/me"] }); })
      .catch(() => {});
  } catch { /* never break the app for a checklist tick */ }
}
