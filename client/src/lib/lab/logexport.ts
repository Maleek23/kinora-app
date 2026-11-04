/**
 * LUTs for camera log footage in DaVinci Resolve (and other grading apps):
 * camera log + gamut in -> Kinora development -> Rec.709 / Gamma 2.4 out.
 * Colour only: grain, halation, vignette and softness stay in the grading app.
 */
import { bakeLut, lookOnly, transformScene, type CustomLut, type LabParams, type Vec3 } from "./pipeline";
import { LOG_SPACES, logToScene, rec709g24ToDwgIntermediate, srgbToRec709g24, type LogSpace } from "./logspaces";

export { LOG_SPACES };
export type { LogSpace };

const LAST_SPACE = "kinora.resolveCamera";
export function lastLogSpace(): LogSpace {
  let id: string | null = null;
  try { id = localStorage.getItem(LAST_SPACE); } catch { /* storage blocked */ }
  return LOG_SPACES.find(s => s.id === id) ?? LOG_SPACES[0];
}
export function rememberLogSpace(id: string) { try { localStorage.setItem(LAST_SPACE, id); } catch { /* storage blocked */ } }

/** The camera's family name for file names, e.g. "Blackmagic Film Gen 5". */
export const shortName = (s: LogSpace) => s.name.split(" /")[0];

/**
 * What the LUT's output encodes: Rec.709 Gamma 2.4 for grading apps ("Simple
 * project", DaVinci YRGB), sRGB for a phone viewfinder, or DaVinci Wide Gamut
 * Intermediate for Resolve Color Managed projects ("dwg"): the Rec.709 Gamma 2.4
 * picture run backwards through Resolve's own DWG -> Rec.709 output transform,
 * so Resolve's output (Output DRT None) shows exactly the Kinora look.
 */
export type LogLutOutput = "rec709g24" | "srgb" | "dwg";

/** Which Resolve project the LUT is for. */
export type ResolveProject = "yrgb" | "managed";
const LAST_PROJECT = "kinora.resolveProject";
export function lastResolveProject(): ResolveProject {
  try { return localStorage.getItem(LAST_PROJECT) === "managed" ? "managed" : "yrgb"; } catch { return "yrgb"; }
}
export function rememberResolveProject(p: ResolveProject) { try { localStorage.setItem(LAST_PROJECT, p); } catch { /* storage blocked */ } }

/** The input for Color Managed LUTs: Resolve's own input transform has already brought every camera into DWG/Intermediate. */
export const DWG_SPACE: LogSpace = LOG_SPACES.find(s => s.id === "davinci-intermediate")!;

export const RESOLVE_PROJECTS: { id: ResolveProject; label: string; short: string; explain: string }[] = [
  { id: "yrgb", label: "Simple project (DaVinci YRGB)", short: "Simple project",
    explain: "Resolve's default. Pick your camera below; the LUT turns its log into the finished Rec.709 picture." },
  { id: "managed", label: "Color managed (DWG)", short: "Color managed",
    explain: "For DaVinci YRGB Color Managed with a DaVinci WG/Intermediate timeline, like Filmbox. Resolve converts each camera itself (Apple Log, BRAW, S-Log3...), so one LUT fits every clip. Set Output DRT (tone mapping) to None. DJI D-Log M: pick it under Footage." },
];

/**
 * Footage choices in a Color Managed project. The first (DWG/Intermediate in)
 * is the normal one: Resolve's input transform converts each camera. The
 * others are for cameras Resolve has no trustworthy input transform for (DJI
 * D-Log M after DJI's LUT): set that clip's Input Color Space to DaVinci
 * WG/Intermediate so Resolve leaves it alone, and the LUT does the conversion.
 */
export function managedHint(space: LogSpace): string {
  return space.id === DWG_SPACE.id
    ? "Every clip, any camera: Resolve's input transform has already turned it into DaVinci WG/Intermediate."
    : space.id === "rec709-camera"
      ? "For DJI D-Log M (Resolve has no reliable input transform for it): set those clips' Input Color Space to DaVinci WG/Intermediate so Resolve leaves them alone, put DJI's D-Log M to Rec.709 LUT on the node before, then this LUT."
      : `Only for ${shortName(space)} clips whose Input Color Space you set to DaVinci WG/Intermediate (so Resolve doesn't convert them first). ${space.hint}`;
}
export const managedLabel = (space: LogSpace) =>
  space.id === DWG_SPACE.id ? "Any camera, via Resolve's input transform (DWG)"
    : space.id === "rec709-camera" ? "DJI D-Log M after DJI's LUT (input left untouched)"
      : `${shortName(space)} (input left untouched)`;

/** File name of a Color Managed (DWG -> DWG) LUT, e.g. "my_look_dwg_color_managed_65.cube". */
export const dwgCubeFileName = (slugName: string, space: LogSpace, size: number, slugify: (s: string) => string) =>
  `${slugName}${space.id === DWG_SPACE.id ? "" : space.id === "rec709-camera" ? "_dji_after_dji_lut" : `_${slugify(shortName(space))}`}_dwg_color_managed_${size}.cube`;

/**
 * Bake a log-input LUT (red fastest, .cube order). Runs in chunks so the page stays
 * responsive; a 65-point cube is 274,625 evaluations.
 */
export async function bakeLogLut(params: LabParams, custom: CustomLut | null, space: LogSpace, size: number, onProgress?: (f: number) => void,
  output: LogLutOutput = "rec709g24"): Promise<Float32Array> {
  const p = { ...lookOnly(params), grain: 0, halation: 0 } as LabParams;
  bakeLut(p, custom, 2); // prepares the look (film simulator tables) once
  // The user's scene-light edits (exposure, white balance) carry over; phone unbake doesn't apply to log
  const ev = Math.pow(2, p.exposure);
  const wb: Vec3 = [1 + 0.18 * p.temperature + 0.04 * p.tint, 1 - 0.08 * p.tint, 1 - 0.18 * p.temperature + 0.04 * p.tint];
  const out = new Float32Array(size ** 3 * 3), st = 1 / (size - 1);
  let i = 0, next = performance.now() + 30;
  for (let b = 0; b < size; b++) {
    for (let g = 0; g < size; g++) for (let r = 0; r < size; r++) {
      const lin = logToScene(space, [r * st, g * st, b * st]);
      const o = transformScene([lin[0] * ev * wb[0], lin[1] * ev * wb[1], lin[2] * ev * wb[2]], p, custom);
      if (output === "srgb") { out[i++] = o[0]; out[i++] = o[1]; out[i++] = o[2]; }
      else if (output === "dwg") {
        const d = rec709g24ToDwgIntermediate([srgbToRec709g24(o[0]), srgbToRec709g24(o[1]), srgbToRec709g24(o[2])]);
        out[i++] = d[0]; out[i++] = d[1]; out[i++] = d[2];
      } else { out[i++] = srgbToRec709g24(o[0]); out[i++] = srgbToRec709g24(o[1]); out[i++] = srgbToRec709g24(o[2]); }
    }
    if (performance.now() > next) {
      onProgress?.((b + 1) / size);
      await new Promise(res => setTimeout(res, 0));
      next = performance.now() + 30;
    }
  }
  onProgress?.(1);
  return out;
}

/** .cube text for a log-input LUT, with the input/output spelled out for the colourist. */
export function writeLogCube(lut: Float32Array, size: number, lookName: string, space: LogSpace, output: LogLutOutput = "rec709g24"): string {
  if (output === "dwg") {
    const from = space.id === DWG_SPACE.id ? "DaVinci Wide Gamut Intermediate" : space.name;
    const title = `Kinora ${lookName} - ${from} to DaVinci Wide Gamut Intermediate (Color Managed)`.replace(/"/g, "'");
    const lines = [
      `# ${title}`,
      `# Input: ${space.name}. Output: DaVinci Wide Gamut / DaVinci Intermediate, for Resolve to display.`,
      `# For DaVinci YRGB Color Managed, Color processing mode Custom, Timeline DaVinci WG/Intermediate,`,
      `# Output Rec.709 Gamma 2.4, Input DRT and Output DRT (tone mapping) None, no gamut mapping.`,
      `# Display-referred: the look tops out at 100-nit Rec.709 white. Colour only.`,
      `# Made with Kinora. Film data adapted from spectral_film_lut (J. Lohse, MIT).`,
      `TITLE "${title}"`, `LUT_3D_SIZE ${size}`, "DOMAIN_MIN 0.0 0.0 0.0", "DOMAIN_MAX 1.0 1.0 1.0",
    ];
    for (let i = 0; i < lut.length; i += 3) lines.push(`${lut[i].toFixed(6)} ${lut[i + 1].toFixed(6)} ${lut[i + 2].toFixed(6)}`);
    return lines.join("\n") + "\n";
  }
  const title = `Kinora ${lookName} - ${space.name} to Rec.709 Gamma 2.4`.replace(/"/g, "'");
  const lines = [
    `# ${title}`,
    `# Input: ${space.name} (log + gamut). Output: Rec.709 / Gamma 2.4 (BT.1886).`,
    `# Colour only: add grain and halation in Resolve (Film Look Creator or OFX).`,
    `# Made with Kinora. Film data adapted from spectral_film_lut (J. Lohse, MIT).`,
    `TITLE "${title}"`, `LUT_3D_SIZE ${size}`, "DOMAIN_MIN 0.0 0.0 0.0", "DOMAIN_MAX 1.0 1.0 1.0",
  ];
  for (let i = 0; i < lut.length; i += 3) lines.push(`${lut[i].toFixed(6)} ${lut[i + 1].toFixed(6)} ${lut[i + 2].toFixed(6)}`);
  return lines.join("\n") + "\n";
}
