/**
 * How a finished photo actually left the Lab, so the export UI can say what
 * happened instead of always claiming "Saved".
 *
 * A web page has no route into the Photos library: the share sheet can put a
 * photo there (the user taps Save Image), a browser download lands in Files,
 * and dismissing the sheet saves nothing at all. Only the native app's save
 * bridge (window.chromaLabSave, installed by the iPhone app) writes straight
 * to Photos. Each outcome below is one of those real endings:
 *
 *   native-saved  the save bridge took the file (in the app: it's in Photos)
 *   shared        the share sheet completed (the user picked a destination)
 *   downloaded    a browser download was triggered (Files › Downloads)
 *   cancelled     the user dismissed the share sheet — nothing was saved
 *   failed        delivery threw; callers surface it through their error path
 *
 * "Saved" may only be claimed for the verified endings: native-saved and
 * shared (see deliveryVerified). A cancelled sheet is never dressed up as a
 * download the user didn't ask for.
 */

export type DeliveryOutcome = "native-saved" | "shared" | "downloaded" | "cancelled" | "failed";

/** A finished photo's delivery result, plus the render stats to report with it. */
export interface FinishedDelivery {
  outcome: DeliveryOutcome;
  /** "4050 × 5400 · 76.3 MB" — the render, stated without a delivery claim. */
  stats: string;
}

/** Share-sheet dismissal surfaces as a DOMException named "AbortError". */
export function isAbortError(e: unknown): boolean {
  return !!e && typeof e === "object" && (e as { name?: unknown }).name === "AbortError";
}

export interface DeliverDeps {
  /** True when this browser can share files at all. */
  canShare: () => boolean;
  /** Open the share sheet with the file. Rejects with AbortError on dismissal. */
  share: () => Promise<void>;
  /**
   * The non-share route: the native save bridge when one is installed,
   * otherwise a browser download. Reports which one it was.
   */
  fallback: () => Promise<"native-saved" | "downloaded">;
}

/**
 * Deliver one finished file: share sheet first (the only web route into
 * Photos), the fallback only when sharing is unavailable or fails for a real
 * reason. A dismissed sheet returns "cancelled" and the fallback never runs.
 * Hard failures (the fallback itself throwing) propagate to the caller —
 * that's the "failed" ending, shown through the caller's error state.
 */
export async function deliverFile(deps: DeliverDeps): Promise<Exclude<DeliveryOutcome, "failed">> {
  if (deps.canShare()) {
    try {
      await deps.share();
      return "shared";
    } catch (e) {
      if (isAbortError(e)) return "cancelled";
      /* a real share failure: fall through to the download/bridge route */
    }
  }
  return deps.fallback();
}

/** The endings where claiming "Saved" is honest: the file's arrival is verified. */
export function deliveryVerified(outcome: DeliveryOutcome): boolean {
  return outcome === "native-saved" || outcome === "shared";
}

/** The status line for a finished photo: render stats plus the verb that happened. */
export function deliveryStatusText(outcome: DeliveryOutcome, stats: string, opts: { ios?: boolean } = {}): string {
  switch (outcome) {
    case "native-saved": return `Saved: ${stats}`;
    case "shared": return `${stats} · Shared`;
    case "downloaded": return opts.ios ? `${stats} · Downloaded to Files › Downloads` : `${stats} · Downloaded`;
    case "cancelled": return "Not saved — export cancelled.";
    case "failed": return "Export failed. Try again.";
  }
}
