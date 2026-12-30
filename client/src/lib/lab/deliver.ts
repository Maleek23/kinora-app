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
 *
 * Delivery is two-step on the web (see prepareDelivery): iOS only honours
 * navigator.share() inside the user-activation window of a tap, and a photo
 * render takes seconds — by the time a one-step export reaches share(), the
 * activation has expired, share() rejects, and the silent download fallback
 * is swallowed by in-app webviews. So the web flow renders first, holds the
 * file in a ready state, and delivers from the Save / Share button's own tap.
 * Inside the app the save bridge needs no activation, so delivery there still
 * fires immediately after the render.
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

/**
 * A rendered photo held for its delivery tap. Preparing one attempts NO
 * delivery — the share sheet and the download only run when deliver() is
 * called from a fresh tap, inside iOS's user-activation window. deliver()
 * may be called again after a cancel: the rendered file is retained, so a
 * dismissed sheet never strands the render.
 */
export interface PreparedDelivery {
  kind: "prepared";
  /** "4050 × 5400 · 76.3 MB" — the render, stated without a delivery claim. */
  stats: string;
  /** Deliver the held file now. Safe to retry after a "cancelled" outcome. */
  deliver: () => Promise<FinishedDelivery>;
}

export function isPreparedDelivery(x: unknown): x is PreparedDelivery {
  return !!x && typeof x === "object"
    && (x as { kind?: unknown }).kind === "prepared"
    && typeof (x as PreparedDelivery).deliver === "function";
}

/** Hold a rendered file for a later delivery tap; nothing is shared or downloaded yet. */
export function prepareDelivery(deps: DeliverDeps, stats: string): PreparedDelivery {
  return {
    kind: "prepared",
    stats,
    deliver: async () => ({ outcome: await deliverFile(deps), stats }),
  };
}

/** The ready state's status line: the render is stated, the save is not claimed. */
export function deliveryReadyText(stats: string): string {
  return `Ready: ${stats} — not saved yet.`;
}

export type PhotoSessionState = "empty" | "ready" | "delivering" | "done";

/**
 * The two-step export's state machine, kept pure so it can be pinned by
 * tests: attach a fresh render → "ready" (nothing delivered); deliver() from
 * the Save / Share tap → the outcome decides: a verified or downloaded
 * ending is "done" and the render is released, a cancelled sheet returns to
 * "ready" with the file retained for another tap, and a hard failure also
 * returns to "ready" (the error surfaces through the caller's status line).
 */
export interface PhotoExportSession {
  readonly state: PhotoSessionState;
  readonly prepared: PreparedDelivery | null;
  readonly last: FinishedDelivery | null;
  /** Hold a freshly rendered photo. Replaces any undelivered render. */
  attach: (p: PreparedDelivery) => void;
  /** Deliver the held photo from a fresh tap. */
  deliver: () => Promise<FinishedDelivery>;
  /** Drop the held photo (the edit or export choices changed under it). */
  clear: () => void;
}

export function createPhotoExportSession(): PhotoExportSession {
  let state: PhotoSessionState = "empty";
  let prepared: PreparedDelivery | null = null;
  let last: FinishedDelivery | null = null;
  return {
    get state() { return state; },
    get prepared() { return prepared; },
    get last() { return last; },
    attach(p) { prepared = p; last = null; state = "ready"; },
    async deliver() {
      if (!prepared || state === "delivering") throw new Error("No rendered photo is waiting to be saved.");
      const p = prepared;
      state = "delivering";
      try {
        const d = await p.deliver();
        last = d;
        if (d.outcome === "cancelled") {
          state = "ready"; // the file is retained — the Save / Share tap can be repeated
        } else {
          state = "done";
          prepared = null;
        }
        return d;
      } catch (e) {
        state = "ready";
        throw e;
      }
    },
    clear() { prepared = null; last = null; state = "empty"; },
  };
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
