import { useEffect, useMemo, useState } from "react";
import { DEFAULT_PARAMS } from "@/lib/lab/pipeline";
import { decodeTo } from "@/lib/lab/pairs";
import { useLookThumbs, type SourcePixels } from "@/pages/lab/develop/thumbs";

/**
 * Onboarding's sample photos: Kinora's own ungraded originals (the landing's
 * "before" files). Every look on them is rendered here by the engine.
 */
export const SAMPLES = {
  tallinn: { src: "/media/landing/raw-tallinn-before-800.webp", alt: "Old town rooftops" },
  dunes: { src: "/media/landing/raw-dunes-before-800.webp", alt: "Dunes at dusk" },
  cellar: { src: "/media/landing/raw-cellar-before-800.webp", alt: "A wine cellar" },
  drone: { src: "/media/landing/raw-drone-before-800.webp", alt: "Coast from above" },
  bridge: { src: "/media/landing/src-bridge-1280.webp", alt: "A bridge" },
  canal: { src: "/media/landing/src-canal-1280.webp", alt: "A canal" },
  lamp: { src: "/media/landing/src-lamp-1280.webp", alt: "A street lamp" },
  closeup: { src: "/media/landing/src-closeup-1280.webp", alt: "A close-up portrait" },
  trio: { src: "/media/landing/src-trio-1280.webp", alt: "Three friends" },
} as const;
export type SampleKey = keyof typeof SAMPLES;

/** Pick your vibe: nine frames, each a sample through one look. */
export const VIBE: [SampleKey, string][] = [
  ["tallinn", "film-500t"], ["dunes", "film-g200"], ["closeup", "film-160s"],
  ["drone", "film-m400"], ["bridge", "film-e100"], ["canal", "film-h400"],
  ["lamp", "film-v50"], ["cellar", "film-p400"], ["trio", "kinora-k1"],
];

const cache = new Map<string, Promise<SourcePixels>>();

/** A sample (or any image URL) decoded small, once per session. */
export function useSample(src: string | null, edge = 360): SourcePixels | null {
  const [px, setPx] = useState<SourcePixels | null>(null);
  useEffect(() => {
    if (!src) { setPx(null); return; }
    let alive = true;
    const key = `${src}@${edge}`;
    if (!cache.has(key)) cache.set(key, fetch(src).then((r) => r.blob()).then((b) => decodeTo(b, { edge })));
    cache.get(key)!.then((p) => alive && setPx(p)).catch(() => alive && setPx(null));
    return () => { alive = false; };
  }, [src, edge]);
  return px;
}

/** This image through one look, rendered by the engine (colour; no texture). */
export function useRender(src: SourcePixels | null, lookId: string | null): string | undefined {
  const jobs = useMemo(() => (lookId ? [{ key: lookId, params: { ...DEFAULT_PARAMS, look: lookId }, custom: null }] : []), [lookId]);
  const out = useLookThumbs(src, jobs);
  return lookId ? out[lookId] : undefined;
}
