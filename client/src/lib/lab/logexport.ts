/**
 * LUTs for camera log footage in DaVinci Resolve (and other grading apps):
 * camera log + gamut in -> Kinora development -> Rec.709 / Gamma 2.4 out.
 * Colour only: grain, halation, vignette and softness stay in the grading app.
 */
import { bakeLut, lookOnly, transformScene, type CustomLut, type LabParams, type Vec3 } from "./pipeline";
import { LOG_SPACES, logToScene, srgbToRec709g24, type LogSpace } from "./logspaces";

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

/** What the LUT's output encodes: Rec.709 Gamma 2.4 for grading apps, sRGB for a phone viewfinder. */
export type LogLutOutput = "rec709g24" | "srgb";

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
      else { out[i++] = srgbToRec709g24(o[0]); out[i++] = srgbToRec709g24(o[1]); out[i++] = srgbToRec709g24(o[2]); }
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
export function writeLogCube(lut: Float32Array, size: number, lookName: string, space: LogSpace): string {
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
