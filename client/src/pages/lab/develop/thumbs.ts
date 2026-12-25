import { useEffect, useState } from "react";
import type { CustomLut, LabParams } from "@/lib/lab/pipeline";
import { lookPixelsAsync } from "@/lib/lab/colorworker";
import { effectPixels, showsEffects, withLookEffects } from "@/lib/lab/effectthumb";

/** A small copy of a photo or video frame (RGBA, sRGB). */
export type SourcePixels = { data: Uint8ClampedArray; width: number; height: number };

/**
 * Thumbnails of this photo in each look, rendered in the colour worker one at a
 * time (a 17³ LUT per look over a ~112px copy) and cached for the session.
 * Looks with visible effects (tape, flash, a date) go through the full renderer.
 * Until a thumbnail is ready the look shows its colour swatch.
 */
export type ThumbJob = { key: string; params: LabParams; custom: CustomLut | null };
const thumbCache = new WeakMap<SourcePixels, Map<string, string>>();
export function useLookThumbs(src: SourcePixels | null, jobs: ThumbJob[]): Record<string, string> {
  const [thumbs, setThumbs] = useState<Record<string, string>>({});
  const sig = jobs.map(j => j.key).join("|");
  useEffect(() => {
    if (!src) return;
    let cache = thumbCache.get(src);
    if (!cache) { cache = new Map(); thumbCache.set(src, cache); }
    const done = cache;
    setThumbs(Object.fromEntries(jobs.filter(j => done.has(j.key)).map(j => [j.key, done.get(j.key)!])));
    const queue = jobs.filter(j => !done.has(j.key));
    const ctl = new AbortController();
    const canvas = document.createElement("canvas"); canvas.width = src.width; canvas.height = src.height;
    const ctx = canvas.getContext("2d")!;
    // Small thumbnails are fine with a 17³ grid; big previews (landing hero, contact sheet)
    // get the 33³ grid and a higher JPEG quality so they stay sharp on 3x screens.
    const big = src.width * src.height > 400_000, g = big ? 33 : 17;
    let pending: Record<string, string> = {}, flushedAt = performance.now();
    // Hand finished thumbnails to React in batches: one re-render of the editor per
    // thumbnail (150+ looks) kept the main thread busy while the photo was opening
    const flush = () => {
      flushedAt = performance.now();
      if (ctl.signal.aborted || !Object.keys(pending).length) return;
      const add = pending; pending = {};
      setThumbs(t => ({ ...t, ...add }));
    };
    (async () => {
      // One at a time, rendered in the colour worker (the editor's own preview goes first)
      for (const job of queue) {
        if (ctl.signal.aborted) return;
        try {
          const full = withLookEffects(job.params);
          const px = showsEffects(full) ? await effectPixels(src, full, job.custom, ctl.signal) : await lookPixelsAsync(src, job.params, job.custom, g, ctl.signal);
          if (ctl.signal.aborted) return;
          ctx.putImageData(new ImageData(new Uint8ClampedArray(px.buffer as ArrayBuffer), src.width, src.height), 0, 0);
          const url = canvas.toDataURL("image/jpeg", big ? 0.92 : 0.82);
          done.set(job.key, url);
          pending[job.key] = url;
        } catch { if (ctl.signal.aborted) return; /* leave the swatch */ }
        if (performance.now() - flushedAt > 200) flush();
      }
      flush();
    })();
    return () => { ctl.abort(); };
  }, [src, sig]); // eslint-disable-line react-hooks/exhaustive-deps
  return thumbs;
}
