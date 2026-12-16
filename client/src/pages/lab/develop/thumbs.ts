import { useEffect, useState } from "react";
import { bakeLut, sampleCustom, type CustomLut, type LabParams } from "@/lib/lab/pipeline";

/** A small copy of a photo or video frame (RGBA, sRGB). */
export type SourcePixels = { data: Uint8ClampedArray; width: number; height: number };

/**
 * Thumbnails of this photo in each look, rendered off the main path one at a
 * time (a 17³ LUT per look over a ~112px copy) and cached for the session.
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
    let alive = true, handle = 0;
    const canvas = document.createElement("canvas"); canvas.width = src.width; canvas.height = src.height;
    const ctx = canvas.getContext("2d")!;
    type IdleWin = Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number; cancelIdleCallback?: (h: number) => void };
    const w = window as IdleWin;
    const later = (cb: () => void) => (w.requestIdleCallback ? w.requestIdleCallback(cb, { timeout: 120 }) : window.setTimeout(cb, 16));
    const step = () => {
      if (!alive) return;
      const job = queue.shift(); if (!job) return;
      try {
        // Small thumbnails are fine with a 17³ grid; big previews (landing hero, contact sheet)
        // get the 33³ grid and a higher JPEG quality so they stay sharp on 3x screens.
        const big = src.width * src.height > 400_000, g = big ? 33 : 17;
        const lut: CustomLut = { size: g, data: bakeLut(job.params, job.custom, g), title: job.key };
        const out = ctx.createImageData(src.width, src.height), d = src.data;
        for (let i = 0; i < d.length; i += 4) {
          const v = sampleCustom(lut, [d[i] / 255, d[i + 1] / 255, d[i + 2] / 255]);
          out.data[i] = v[0] * 255 + 0.5; out.data[i + 1] = v[1] * 255 + 0.5; out.data[i + 2] = v[2] * 255 + 0.5; out.data[i + 3] = 255;
        }
        ctx.putImageData(out, 0, 0);
        const url = canvas.toDataURL("image/jpeg", big ? 0.92 : 0.82);
        done.set(job.key, url);
        pending[job.key] = url;
      } catch { /* leave the swatch */ }
      // Hand finished thumbnails to React in batches: one re-render of the editor per
      // thumbnail (150+ looks) kept the main thread busy while the photo was opening
      if (!queue.length || performance.now() - flushedAt > 200) flush();
      handle = later(step);
    };
    let pending: Record<string, string> = {}, flushedAt = performance.now();
    const flush = () => {
      flushedAt = performance.now();
      if (!Object.keys(pending).length) return;
      const add = pending; pending = {};
      setThumbs(t => ({ ...t, ...add }));
    };
    handle = later(step);
    return () => { alive = false; (w.cancelIdleCallback ?? clearTimeout)(handle); };
  }, [src, sig]); // eslint-disable-line react-hooks/exhaustive-deps
  return thumbs;
}
