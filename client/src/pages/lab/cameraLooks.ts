import { looksFor, type LookFilter } from "./SectionChips";
import { arrange, builtinParams, lookKey, useLookImageThumbs, useLookPrefs } from "@/lib/lab/looklib";

/**
 * The camera's look strip, shared by the browser and iPhone cameras: hidden looks
 * stay out, favourites come first, and each look shows a photo through it.
 */
export function useCameraLookStrip(section: LookFilter) {
  const prefs = useLookPrefs();
  const strip = arrange(looksFor(section), l => lookKey.builtin(l.id), prefs);
  const thumbs = useLookImageThumbs(strip.map(l => ({ key: lookKey.builtin(l.id), params: builtinParams(l.id, {}) })));
  const thumbFor = (id: string): string | undefined => thumbs[lookKey.builtin(id)];
  return { strip, thumbFor };
}
