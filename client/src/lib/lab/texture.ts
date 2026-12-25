/**
 * Kinora film texture: maps an edit's texture settings to the renderer.
 *
 * The renderer runs the stages in the order they happen to film:
 *   lens & filter (aberration, diffusion filter)  ->  exposure (bloom, halation,
 *   light leaks, irradiation, MTF, acutance, DIR couplers)  ->  development (grain
 *   from particles)  ->  the look (negative + print, the 3D LUT)  ->  print (fog,
 *   crossover, mottle, print grain). See docs/LAB.md, "Physical effects".
 * Sizes are fractions of the frame and depend on the film gauge, so a preview
 * and a full-resolution export look the same.
 */
import { LOOKS, type LabParams } from "./pipeline";
import type { TapeText } from "./tape";
import { skinRender, type SkinRender } from "./skin";

export type Gauge = "8" | "16" | "35" | "65";
export const GAUGES: { id: Gauge; name: string; note: string }[] = [
  { id: "65", name: "65mm", note: "Very fine grain, crisp" },
  { id: "35", name: "35mm", note: "Classic cinema" },
  { id: "16", name: "16mm", note: "Visible grain, softer" },
  { id: "8", name: "8mm", note: "Heavy grain, home-movie softness" },
];

/**
 * Per-gauge scale: grain dye-cloud size and MTF blur as a fraction of the frame's long
 * edge, plus the physical frame width and perforation pitch (mm) for effects whose
 * size is set in millimetres (halation, sprocket holes, DIR diffusion).
 * Frames: 65mm 52.5, Super 35 24.9, Super 16 12.5, Super 8 5.8 mm wide.
 */
export const GAUGE_SCALE: Record<Gauge, { grain: number; mtf: number; frameMm: number; perfMm: number }> = {
  "65": { grain: 0.00045, mtf: 0.00035, frameMm: 52.5, perfMm: 4.75 },
  "35": { grain: 0.0008, mtf: 0.0006, frameMm: 24.9, perfMm: 4.75 },
  "16": { grain: 0.0016, mtf: 0.0011, frameMm: 12.5, perfMm: 7.62 },
  "8": { grain: 0.003, mtf: 0.002, frameMm: 5.8, perfMm: 4.23 },
};

export interface TextureState {
  grain: number; grainSize: number; halation: number; halationRadius: number;
  softness: number; vignette: number;
  gauge: Gauge; bloom: number; irradiation: number; acutance: number; aberration: number; chromaBleed: number;
  weave: number; fog: number; leak: number; mono: boolean;
  /** Light leak: a soft glow, or an end-of-roll edge burn; edge, depth, position along the edge, slow drift (video). */
  leakType: "glow" | "burn" | "lip"; leakEdge?: "bottom" | "top" | "left" | "right"; leakSize: number; leakPos: number; leakDrift: number;
  /** Sprocket-hole shadowing of an edge or lip leak (0..1); the roll's seed for the leak's ragged shape. */
  leakSprocket?: number; leakSeed?: number;
  /** Diffusion filter family for the mist amount. */
  mistType?: "mist" | "black" | "glimmer" | "bloom";
  /** DIR couplers: inter-layer inhibition (0..1). */
  layerInteraction?: number;
  /** Development push (stops) from Print Lab: coarser grain. */
  push?: number;
  grainType: "smooth" | "crystal"; clump: number;
  grainShadows: number; grainMids: number; grainHighs: number; printGrain: number;
  crossover: number; crossoverHue: number; mottle: number; mottleFreeze: boolean;
  halationHue: number; flicker: number; edgeColor: number;
  /** Camera body: lens, filter, sensor and extras. */
  cornerSoft: number; distortion: number; lensFalloff: number; flare: number;
  mist: number; mistSpread: number; glow: number; smear: number; noise: number; flash: number;
  dateStamp: boolean; dateCorner: "br" | "bl" | "tr" | "tl"; stampDate: string;
  frame: "none" | "film" | "print" | "instant";
  /** Analogue video tape (0..1) and the recorder's on-screen text. See tape.ts. */
  tape: number; tapeText: TapeText;
  /** Adaptive skin (protect, auto balance, mask overlay). Colour, not texture: kept when texture is bypassed. */
  skin?: SkinRender;
}

export const NO_TEXTURE: TextureState = {
  grain: 0, grainSize: 1, halation: 0, halationRadius: 0.5, softness: 0, vignette: 0,
  gauge: "35", bloom: 0, irradiation: 0, acutance: 0, aberration: 0, chromaBleed: 0, weave: 0, fog: 0, leak: 0, mono: false,
  leakType: "glow", leakSize: 0.4, leakPos: 0.35, leakDrift: 0,
  grainType: "smooth", clump: 0, grainShadows: 1, grainMids: 1, grainHighs: 1, printGrain: 0,
  crossover: 0, crossoverHue: 220, mottle: 0, mottleFreeze: false, halationHue: 0.35, flicker: 0, edgeColor: 0,
  cornerSoft: 0, distortion: 0, lensFalloff: 0, flare: 0, mist: 0, mistSpread: 0.5, glow: 0, smear: 0, noise: 0, flash: 0,
  dateStamp: false, dateCorner: "br", stampDate: "", frame: "none", tape: 0, tapeText: "none",
};

/** A stable small number per photo or clip (its gallery id): its frame on the roll, for the leak's shape. */
export function frameSeed(id: string | number | undefined): number {
  const s = String(id ?? "");
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return ((h >>> 0) % 9973) + 1;
}

/** Is this look black and white (one grain layer)? */
export const isMonoLook = (id: string): boolean => {
  const l = LOOKS.find(x => x.id === id) as { section?: string; id: string; baseId?: string } | undefined;
  if (l?.baseId) return isMonoLook(l.baseId);
  return !!l && (l.section === "Black & White" || l.id === "mono");
};

/**
 * Texture for rendering. Older edits only have grain/halation/softness/vignette;
 * the new stages default to off so they keep rendering as before, plus a light
 * 35mm resolution falloff whenever grain is on (grain implies film).
 */
export function textureState(p: Partial<LabParams>, opts: { video?: boolean; off?: boolean; skinMask?: boolean } = {}): TextureState {
  if (opts.off) return { ...NO_TEXTURE };
  const skin = skinRender(p, !!opts.skinMask);
  if (p.textureBypass) return { ...NO_TEXTURE, skin };
  return {
    skin,
    grain: p.grain ?? 0, grainSize: p.grainSize ?? 1,
    halation: p.halation ?? 0, halationRadius: p.halationRadius ?? 0.5,
    softness: p.softness ?? 0, vignette: p.vignette ?? 0,
    gauge: (p.gauge ?? "35") as Gauge,
    bloom: p.bloom ?? 0, irradiation: p.irradiation ?? 0, acutance: p.acutance ?? 0,
    aberration: p.aberration ?? 0, chromaBleed: p.chromaBleed ?? 0, weave: opts.video ? p.weave ?? 0 : 0,
    fog: p.fog ?? 0, leak: p.leak ?? 0, mono: isMonoLook(p.look ?? ""),
    leakType: p.leakType ?? "glow", leakEdge: p.leakEdge, leakSize: p.leakSize ?? 0.4, leakPos: p.leakPos ?? 0.35,
    leakDrift: opts.video ? p.leakDrift ?? 0 : 0, leakSprocket: p.leakSprocket ?? 0, leakSeed: p.leakSeed ?? 0,
    mistType: p.mistType ?? "black", layerInteraction: p.layerInteraction ?? 0, push: p.push ?? 0,
    grainType: p.grainType ?? "smooth", clump: p.clump ?? 0,
    grainShadows: p.grainShadows ?? 1, grainMids: p.grainMids ?? 1, grainHighs: p.grainHighs ?? 1,
    printGrain: p.printGrain ?? 0, crossover: p.crossover ?? 0, crossoverHue: p.crossoverHue ?? 220,
    mottle: p.mottle ?? 0, mottleFreeze: !!p.mottleFreeze, halationHue: p.halationHue ?? 0.35,
    flicker: opts.video ? p.flicker ?? 0 : 0, edgeColor: p.edgeColor ?? 0,
    cornerSoft: p.cornerSoft ?? 0, distortion: p.distortion ?? 0, lensFalloff: p.lensFalloff ?? 0, flare: p.flare ?? 0,
    mist: p.mist ?? 0, mistSpread: p.mistSpread ?? 0.5, glow: p.glow ?? 0, smear: p.smear ?? 0, noise: p.noise ?? 0, flash: p.flash ?? 0,
    dateStamp: !!p.dateStamp, dateCorner: p.dateCorner ?? "br", stampDate: p.stampDate ?? "", frame: p.frame ?? "none",
    tape: p.tape ?? 0, tapeText: p.tapeText ?? "none",
  };
}
