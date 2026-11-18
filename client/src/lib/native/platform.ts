/**
 * Running inside the Kinora iPhone app (Capacitor) vs a normal browser.
 *
 * In the app the page is served from the device (capacitor://localhost), so
 * relative /api calls would go nowhere. They are sent to the hosted Kinora API
 * instead. The Lab itself never needs the network: photos, looks and exports
 * stay on the phone.
 */
import { Capacitor } from "@capacitor/core";

export const isNativeApp = () => Capacitor.isNativePlatform();

/**
 * Web purchases (plans, LUT packs, the Founder lifetime deal, Stripe billing)
 * are hidden inside the iPhone app. App Store guideline 3.1.1 requires in-app
 * purchase for digital goods sold in the app, and outside the US storefront an
 * app may not link to or advertise other ways to buy (3.1.1(a), 3.1.3). Until
 * the app sells through StoreKit, it shows no prices, buy buttons or links to
 * Plans. Bought on the web? Sign in and it's there (3.1.3(b)).
 *
 * QA on the web: localStorage "kinora.simulateNative" = "1" turns this on.
 */
export function hideWebPurchases(): boolean {
  if (isNativeApp()) return true;
  if (import.meta.env?.VITE_HIDE_WEB_PURCHASES === "true") return true;
  try { return typeof localStorage !== "undefined" && localStorage.getItem("kinora.simulateNative") === "1"; } catch { return false; }
}

/**
 * Adds `kinora-no-web-purchases` to <html> when purchases are hidden; CSS in
 * index.css then hides every link to /upgrade and anything marked
 * data-web-purchase, wherever it appears.
 */
export function installPurchaseVisibility() {
  if (typeof document === "undefined" || !hideWebPurchases()) return;
  document.documentElement.classList.add("kinora-no-web-purchases");
}

/** Where /api requests go. Web builds use relative paths unless VITE_API_BASE is set. */
export const API_BASE: string =
  (import.meta.env?.VITE_API_BASE as string | undefined) ??
  (isNativeApp() ? "https://chroma-lab-preview.onrender.com" : "");

/**
 * The public web address for links people share (look cards, recipe links).
 * VITE_PUBLIC_URL when set; on the web, this page's own address; in the
 * iPhone app (whose pages aren't on the web), the server the app talks to.
 */
export function siteOrigin(): string {
  const set = (import.meta.env?.VITE_PUBLIC_URL as string | undefined)?.replace(/\/+$/, "");
  if (set) return set;
  const here = typeof window !== "undefined" ? window.location.origin : "";
  if (/^https?:\/\//.test(here) && !isNativeApp()) return here;
  return API_BASE || "https://kinorafilm.com";
}

/** Point relative /api calls at API_BASE (no-op on the web, where API_BASE is ""). */
export function installApiBase() {
  if (!API_BASE || typeof window === "undefined") return;
  const orig = window.fetch.bind(window);
  window.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
    if (typeof input === "string" && input.startsWith("/api")) input = API_BASE + input;
    return orig(input, init);
  };
}

/**
 * In the app, "download" means: photos and videos go to the Photos app, LUT
 * files and packs open the iOS share sheet (Files, AirDrop, Messages...).
 * The Lab calls window.chromaLabSave when it exists.
 */
export function installNativeSave() {
  if (!isNativeApp() || typeof window === "undefined") return;
  (window as unknown as { chromaLabSave: (d: Blob, f: string) => Promise<void> }).chromaLabSave = async (data, filename) => {
    const ext = filename.split(".").pop()?.toLowerCase() ?? "";
    if (["jpg", "jpeg", "png", "heic", "mp4", "mov"].includes(ext)) {
      const { saveToPhotos } = await import("./camera");
      await saveToPhotos(data, filename);
      return;
    }
    const file = new File([data], filename, { type: data.type || "application/octet-stream" });
    if (navigator.canShare?.({ files: [file] })) {
      try { await navigator.share({ files: [file], title: filename }); }
      catch (e) { if ((e as DOMException).name !== "AbortError") throw e; }
      return;
    }
    throw new Error("Sharing files isn't available on this device.");
  };
}
