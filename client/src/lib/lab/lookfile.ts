/**
 * .kinora look files: one look as plain text (JSON), so it can be shared,
 * kept in a project folder or versioned with a show.
 *
 * Everything is stored by NAME, not by position in a menu: the film stock by
 * its id and display name, the camera log format by id and name, and every
 * setting by its parameter name. A file written today still opens after the
 * look list is reordered or extended; anything the reader doesn't recognise is
 * kept out and reported, never guessed.
 */
import { BODY_KEYS, DEFAULT_PARAMS, LOOKS, PHOTO_KEYS, PRINT_LAB_KEYS, PRINT_NEGATIVES, PRINT_STOCKS, type CustomLut, type LabParams } from "./pipeline";
import { LOG_SPACES } from "./logspaces";
import type { SavedLook } from "./gallery";
import { sanitizeGrade } from "./grade";
import { KINORA_FORMAT, KINORA_VERSION, type KinoraFile } from "@shared/kinora";

export { KINORA_FORMAT, KINORA_VERSION };
export type { KinoraFile };

/** Settings that belong to one photo, never to a look. */
const SOURCE_ONLY = new Set<string>(PHOTO_KEYS);

const b64 = (bytes: Uint8Array) => {
  let s = ""; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
};
const unb64 = (s: string) => Uint8Array.from(atob(s), c => c.charCodeAt(0));

export function writeKinora(look: { name: string; params: LabParams; custom?: CustomLut | null; category?: string; origin?: string; created?: number }, logSpaceId?: string): string {
  const stock = LOOKS.find(l => l.id === look.params.look);
  const settings: KinoraFile["settings"] = {};
  for (const [k, v] of Object.entries(look.params)) {
    if (k === "look" || SOURCE_ONLY.has(k) || v === undefined || v === null) continue;
    if (typeof v === "number" || typeof v === "string" || typeof v === "boolean") settings[k] = v;
  }
  const space = logSpaceId ? LOG_SPACES.find(s => s.id === logSpaceId) : undefined;
  const created = typeof look.created === "number" && Number.isFinite(look.created) ? new Date(look.created) : new Date();
  const file: KinoraFile = {
    format: KINORA_FORMAT, version: KINORA_VERSION, name: look.name, created: created.toISOString(), app: "Kinora",
    stock: look.params.look === "custom" ? { id: "custom", name: "Custom LUT" } : stock ? { id: stock.id, name: stock.name } : null,
    settings,
    ...(look.params.grade ? { grade: look.params.grade } : {}),
    ...(space ? { logSpace: { id: space.id, name: space.name } } : {}),
    ...(look.custom ? { custom: {
      title: look.custom.title, size: look.custom.size, encoding: "float32-le-base64" as const,
      data: b64(new Uint8Array(look.custom.data.buffer, look.custom.data.byteOffset, look.custom.data.byteLength)),
    } } : {}),
    ...(look.category ? { category: look.category } : {}),
    ...(look.origin ? { origin: look.origin } : {}),
  };
  return JSON.stringify(file, null, 2) + "\n";
}

export interface ReadResult { look: SavedLook; warnings: string[]; logSpaceId?: string }

export function readKinora(text: string): ReadResult {
  let raw: Partial<KinoraFile>;
  try { raw = JSON.parse(text); } catch { throw new Error("This isn't a Kinora look file (it isn't valid JSON)."); }
  if (raw.format !== KINORA_FORMAT) throw new Error("This isn't a Kinora look file.");
  if (typeof raw.version !== "number" || raw.version > KINORA_VERSION) throw new Error("This look was made with a newer Kinora. Update the app to open it.");
  const warnings: string[] = [];
  const params: LabParams = { ...DEFAULT_PARAMS };
  const known = new Set(Object.keys(DEFAULT_PARAMS).concat([
    "boldness", "unbake", "filmBalance", "vignette", "softness", "gauge", "bloom", "irradiation", "acutance", "aberration", "chromaBleed", "weave", "fog", "leak",
    "leakType", "leakEdge", "leakSize", "leakPos", "leakDrift", "leakSprocket", "leakSeed", "layerInteraction",
    "textureBypass", "grainType", "clump", "grainShadows", "grainMids", "grainHighs", "printGrain", "crossover", "crossoverHue", "mottle",
    "mottleFreeze", "halationHue", "flicker", "edgeColor", "rolloff", "skinBright", "skinSat", "skinTint",
    "skinProtect", "skinLine", "skinRange", "skinWarmth", "skinAuto", "skinDeep",
    ...BODY_KEYS, ...PRINT_LAB_KEYS,
  ]));
  for (const [k, v] of Object.entries(raw.settings ?? {})) {
    if (SOURCE_ONLY.has(k) || k === "look") continue;
    if (!known.has(k)) { warnings.push(`Skipped an unknown setting “${k}”.`); continue; }
    // Print Lab picks by id; one this Kinora doesn't know is left out (the look's own is used)
    if (k === "printNeg" && !PRINT_NEGATIVES.some(n => n.id === v)) { warnings.push(`This Kinora doesn't have the negative “${v}”; using the look's own.`); continue; }
    if (k === "printStock" && !PRINT_STOCKS.some(n => n.id === v)) { warnings.push(`This Kinora doesn't have the print “${v}”; using the look's own.`); continue; }
    (params as unknown as Record<string, unknown>)[k] = v;
  }
  if (raw.grade !== undefined) {
    const g = sanitizeGrade(raw.grade);
    if (g) params.grade = g; else warnings.push("The grade in this file couldn't be read and was left out.");
  }
  // Stock by id, then by display name; never by position
  const want = raw.stock;
  let custom: SavedLook["custom"] = null;
  if (raw.custom?.encoding === "float32-le-base64") {
    const bytes = unb64(raw.custom.data);
    const data = new Float32Array(bytes.buffer, bytes.byteOffset, Math.floor(bytes.byteLength / 4));
    if (data.length === raw.custom.size ** 3 * 3) custom = { title: raw.custom.title, size: raw.custom.size, data: new Float32Array(data) };
    else warnings.push("The LUT inside this file is damaged and was left out.");
  }
  if (want?.id === "custom") params.look = custom ? "custom" : DEFAULT_PARAMS.look;
  else if (want) {
    const hit = LOOKS.find(l => l.id === want.id) ?? LOOKS.find(l => l.name.toLowerCase() === want.name?.toLowerCase());
    if (hit) params.look = hit.id;
    else { params.look = DEFAULT_PARAMS.look; warnings.push(`This Kinora doesn't have the film “${want.name}”; using the default look instead.`); }
  }
  const created = typeof raw.created === "string" ? Date.parse(raw.created) : NaN;
  const look: SavedLook = {
    id: `k${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`,
    name: (raw.name || "Imported look").slice(0, 80),
    category: raw.category || "Imported",
    created: Number.isFinite(created) ? created : Date.now(),
    updatedAt: Date.now(),
    version: raw.version,
    params, custom,
    origin: "copy",
  };
  const logSpaceId = raw.logSpace && LOG_SPACES.some(s => s.id === raw.logSpace!.id) ? raw.logSpace.id : undefined;
  return { look, warnings, logSpaceId };
}

export const isKinoraFile = (f: File) => /\.kinora$/i.test(f.name);
