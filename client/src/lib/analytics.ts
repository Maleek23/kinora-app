/**
 * First-party product counts. No third-party scripts, no cookies, no personal data.
 *
 * Each event is a name plus a random ID this browser makes up and keeps in
 * localStorage, posted to Kinora's own server (/api/events). It is not tied to
 * the account, email or photos. Nothing is sent when the browser asks not to
 * be tracked (Do Not Track or Global Privacy Control), or in the offline
 * preview build, which has no server. See /privacy#analytics.
 */
export const EVENTS = [
  "landing_view",
  "open_kinora_click",
  "first_look_applied",
  "first_export",
  "waitlist_signup",
  "pack_download",
  "plans_view",
  "checkout_start",
  "purchase_complete",
  "feedback_sent",
  "sign_up",
  "export_prompt_view",
  "export_prompt_click",
  "plans_sheet_view",
  "plans_sheet_click",
  "experiment_exposure",
] as const;
export type EventName = (typeof EVENTS)[number];

const ID_KEY = "kinora.aid";
const ONCE_KEY = "kinora.once.";
let memoryId: string | null = null;
const memoryOnce = new Set<string>();

/** True when the visitor has asked not to be tracked (DNT or GPC). */
export function trackingRefused(): boolean {
  if (typeof navigator === "undefined") return true;
  const nav = navigator as Navigator & { globalPrivacyControl?: boolean; msDoNotTrack?: string };
  const w = typeof window !== "undefined" ? (window as Window & { doNotTrack?: string }) : undefined;
  const dnt = nav.doNotTrack ?? w?.doNotTrack ?? nav.msDoNotTrack;
  return dnt === "1" || dnt === "yes" || nav.globalPrivacyControl === true;
}

/** True in the offline preview build, which answers /api itself and has no server to count on. */
export function isPreviewBuild(): boolean {
  return typeof window !== "undefined" && !!(window as Window & { __kinoraLocalApi?: boolean }).__kinoraLocalApi;
}

function randomId(): string {
  try {
    if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  } catch { /* fall through */ }
  return Array.from({ length: 4 }, () => Math.random().toString(36).slice(2, 10)).join("-");
}

/** The anonymous ID, kept in localStorage; storage can be blocked, so fall back to memory for this visit. */
export function anonId(): string {
  try {
    const v = localStorage.getItem(ID_KEY);
    if (v) return v;
    const id = randomId();
    localStorage.setItem(ID_KEY, id);
    return id;
  } catch {
    return (memoryId ??= randomId());
  }
}

function seen(name: string): boolean {
  try { return localStorage.getItem(ONCE_KEY + name) === "1" || memoryOnce.has(name); } catch { return memoryOnce.has(name); }
}
function markSeen(name: string) {
  memoryOnce.add(name);
  try { localStorage.setItem(ONCE_KEY + name, "1"); } catch { /* memory only */ }
}

/**
 * Count one event. `once` counts it at most once per browser (first look,
 * first export). Never throws and never blocks the UI.
 */
export function track(name: EventName, opts: { once?: boolean; experiment?: string; variant?: string } = {}): void {
  // Activation steps also drive the in-app onboarding (checklist, export prompt, the post-export Plans sheet),
  // which is account data, not tracking: tell it even when counting is refused (see lib/onboarding).
  if (name === "first_look_applied" || name === "first_export") {
    try { window.dispatchEvent(new CustomEvent("kinora:step", { detail: name })); } catch { /* no window */ }
  }
  try {
    if (trackingRefused() || isPreviewBuild()) return;
    if (opts.once) {
      if (seen(name)) return;
      markSeen(name);
    }
    const exp = opts.experiment && opts.variant ? { experiment: opts.experiment, variant: opts.variant } : {};
    const body = JSON.stringify({ name, anonId: anonId(), path: location.pathname.slice(0, 80), ...exp });
    void fetch("/api/events", { method: "POST", headers: { "Content-Type": "application/json" }, body, keepalive: true, credentials: "omit" }).catch(() => {});
  } catch { /* counting must never break the app */ }
}
