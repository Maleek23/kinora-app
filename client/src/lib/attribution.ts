import { anonId, isPreviewBuild, trackingRefused } from "./analytics";

/**
 * Where this visit came from, for the /admin Channels table.
 *
 * On a visit that carries a signal (UTM tags, a `ref=` code, or another site
 * as the referrer), and on the very first visit of this browser, the page
 * sends those signals with the first-party analytics id (lib/analytics). The
 * server maps them to a channel and keeps the first and the latest touch. At
 * sign-up the same id links that channel to the new account.
 *
 * Do Not Track or Global Privacy Control: no id is sent or kept; the server
 * only adds one to today's "unknown" visit count (once per tab session).
 */
const FIRST_KEY = "kinora.attr.first";
const UNKNOWN_KEY = "kinora.attr.unknown";
let sentThisLoad = false;

function storageGet(s: Storage | undefined, k: string) { try { return s?.getItem(k) ?? null; } catch { return null; } }
function storageSet(s: Storage | undefined, k: string, v: string) { try { s?.setItem(k, v); } catch { /* blocked */ } }

function post(body: unknown) {
  void fetch("/api/attribution/touch", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), keepalive: true, credentials: "omit" }).catch(() => {});
}

export function captureAttribution(): void {
  try {
    if (sentThisLoad || typeof window === "undefined" || isPreviewBuild()) return;
    sentThisLoad = true;
    if (trackingRefused()) {
      if (!storageGet(window.sessionStorage, UNKNOWN_KEY)) {
        storageSet(window.sessionStorage, UNKNOWN_KEY, "1");
        post({ unknown: true });
      }
      return;
    }
    const q = new URLSearchParams(window.location.search);
    const get = (k: string) => q.get(k)?.slice(0, 100) || null;
    let referrerHost: string | null = null;
    try {
      const r = document.referrer ? new URL(document.referrer) : null;
      if (r && r.host !== window.location.host) referrerHost = r.hostname;
    } catch { /* no referrer */ }
    const touch = {
      anonId: anonId(),
      utmSource: get("utm_source"), utmMedium: get("utm_medium"), utmCampaign: get("utm_campaign"),
      ref: get("ref"), referrerHost, landing: window.location.pathname.slice(0, 80),
    };
    const signal = !!(touch.utmSource || touch.utmMedium || touch.ref || referrerHost);
    const first = !storageGet(window.localStorage, FIRST_KEY);
    if (!signal && !first) return;
    storageSet(window.localStorage, FIRST_KEY, "1");
    post(touch);
  } catch { /* attribution must never break the app */ }
}

/** Sent with the sign-up form: the analytics id, unless the visitor refuses tracking. */
export function attributionForSignup(): { anonId?: string } {
  try {
    if (trackingRefused() || isPreviewBuild()) return {};
    return { anonId: anonId() };
  } catch { return {}; }
}
