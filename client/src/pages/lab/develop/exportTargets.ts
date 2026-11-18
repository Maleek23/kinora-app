/**
 * Develop › Export targets and the engine job each one runs. Pure (no React),
 * so the mapping from the target knob to a file can be tested.
 */
import type { ResolveProject } from "@/lib/lab/logexport";

export type TargetId = "capcut" | "resolve" | "applelog" | "dlogm" | "slog3" | "dwg" | "lightroom" | "photo";
export interface Target { id: TargetId; name: string; sub: string; log: boolean | null; cs: string; guide: string; app: string }

export const TARGETS: Target[] = [
  { id: "capcut", name: "CapCut", sub: "Normal video", log: false, cs: "REC.709", guide: "capcut", app: "CapCut" },
  { id: "resolve", name: "Resolve", sub: "Simple project", log: null, cs: "REC.709", guide: "resolve", app: "Resolve" },
  { id: "applelog", name: "Apple Log", sub: "iPhone log", log: true, cs: "APPLE LOG", guide: "finalcut", app: "Final Cut Pro or Resolve" },
  { id: "dlogm", name: "DJI D-Log M", sub: "Flat footage", log: true, cs: "D-LOG M", guide: "dji", app: "Resolve (D-Log M)" },
  { id: "slog3", name: "S-Log3", sub: "Sony log", log: true, cs: "S-LOG3", guide: "resolve", app: "Resolve" },
  { id: "dwg", name: "DWG", sub: "Color managed", log: true, cs: "DAVINCI WG", guide: "dwg", app: "Resolve (Color Managed)" },
  { id: "lightroom", name: "Lightroom", sub: "Profile", log: false, cs: "SRGB", guide: "lightroom", app: "Lightroom or Camera Raw" },
  { id: "photo", name: "Photo", sub: "Finished photo", log: false, cs: "SRGB", guide: "photo", app: "your photo apps" },
];

/** What one export is, in engine terms. */
/** .xmp: a Lightroom / Camera Raw profile carrying the LUT (always 32-point, Camera Raw's limit). */
export type LutFormat = "cube" | "3dl" | "xmp";
export type ExportJob =
  | { kind: "lut"; size: number; format: LutFormat }
  | { kind: "log"; spaceId: string; size: number; project: ResolveProject }
  | { kind: "finished" };

/** The engine work for a target, footage and grid: pure, so it can be tested. */
export function jobFor(t: TargetId, foot: "normal" | "log", grid: number, format: LutFormat, logSpace: string): ExportJob {
  switch (t) {
    case "photo": return { kind: "finished" };
    case "lightroom": return { kind: "lut", size: 32, format: "xmp" };
    case "capcut": return { kind: "lut", size: format === "3dl" ? 17 : grid, format };
    case "resolve": return foot === "log" ? { kind: "log", spaceId: logSpace, size: grid, project: "yrgb" } : { kind: "lut", size: format === "3dl" ? 17 : grid, format };
    case "applelog": return { kind: "log", spaceId: "applelog", size: grid, project: "yrgb" };
    case "dlogm": return { kind: "log", spaceId: "rec709-camera", size: grid, project: "yrgb" };
    case "slog3": return { kind: "log", spaceId: "slog3", size: grid, project: "yrgb" };
    case "dwg": return { kind: "log", spaceId: "davinci-intermediate", size: grid, project: "managed" };
  }
}

/** Approximate file size of a LUT, for the LCD. */
export function lutBytes(size: number, format: LutFormat) {
  if (format === "xmp") return Math.round(size ** 3 * 6 * 0.55 * 1.25) + 2000; // zlib, then base-85
  return size ** 3 * (format === "3dl" ? 15 : 27) + 400;
}

