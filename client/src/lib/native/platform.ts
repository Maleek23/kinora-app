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

/** Where /api requests go. Web builds use relative paths unless VITE_API_BASE is set. */
export const API_BASE: string =
  (import.meta.env.VITE_API_BASE as string | undefined) ??
  (isNativeApp() ? "https://chroma-lab-preview.onrender.com" : "");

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
