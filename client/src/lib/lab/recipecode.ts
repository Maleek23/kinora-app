/**
 * Recipe codes: a short, shareable text code for a look and its settings
 * (look, Print Lab, grade, texture, skin), e.g. `K1Ad3N0aW…`. Paste one into
 * Develop ("Paste recipe code") or open /r/<code> to apply it.
 *
 * Format (spec in docs/LAB.md, "Recipe codes"):
 *
 *   "K" + version digit + base64url(payload + CRC-16)
 *
 * Version 1 payload:
 *   look id      1 byte prefix index (LOOK_PREFIXES) + 1 byte length + ASCII
 *   fields       repeated: tag byte, then a value. Tag bit 7 set = a byte
 *                string (length byte + bytes; empty = "unset"); clear = a
 *                zigzag varint of the value × the field's scale.
 *   CRC-16/CCITT-FALSE over "K1" + payload, big-endian.
 *
 * Only the settings that differ from the look as Kinora designs it are
 * written, so a plain look is about 20 characters. Field tags are
 * append-only: a decoder skips tags it doesn't know (a code from a newer
 * Kinora still opens, minus the new settings) and old codes keep decoding.
 * Per-photo settings (crop, phone unbake, RAW gain, metadata) never travel.
 */
import { DEFAULT_PARAMS, LOOKS, pickLook, type LabParams } from "./pipeline";
import type { Grade } from "./grade";

export const RECIPE_CODE_VERSION = 1;

/** Look id prefixes, by index. Append only. */
const LOOK_PREFIXES = ["", "style-", "film-", "style-cp-", "body-", "dig-"] as const;

type Num = { k: keyof LabParams; s: number };
type Str = { k: keyof LabParams; str: true };
type Bool = { k: keyof LabParams; bool: true };
type GradeField = { k: "grade"; grade: true };
type Field = Num | Str | Bool | GradeField;

/** Field table for version 1. Tag = index. Append only: never reorder or remove. */
const FIELDS: Field[] = [
  { k: "exposure", s: 100 }, { k: "contrast", s: 100 }, { k: "highlights", s: 100 }, { k: "shadows", s: 100 },
  { k: "temperature", s: 100 }, { k: "tint", s: 100 }, { k: "saturation", s: 100 }, { k: "lookStrength", s: 100 },
  { k: "boldness", s: 100 }, { k: "filmBalance", s: 100 }, { k: "grain", s: 100 }, { k: "grainSize", s: 100 },
  { k: "halation", s: 100 }, { k: "halationRadius", s: 100 }, { k: "vignette", s: 100 }, { k: "softness", s: 100 },
  { k: "gauge", str: true }, { k: "bloom", s: 100 }, { k: "irradiation", s: 100 }, { k: "acutance", s: 100 },
  { k: "aberration", s: 100 }, { k: "chromaBleed", s: 100 }, { k: "weave", s: 100 }, { k: "fog", s: 100 },
  { k: "leak", s: 100 }, { k: "leakType", str: true }, { k: "leakEdge", str: true }, { k: "leakSize", s: 100 },
  { k: "leakPos", s: 100 }, { k: "leakDrift", s: 100 }, { k: "leakSprocket", s: 100 }, { k: "leakSeed", s: 1 },
  { k: "layerInteraction", s: 100 }, { k: "textureBypass", bool: true }, { k: "grainType", str: true }, { k: "clump", s: 100 },
  { k: "grainShadows", s: 100 }, { k: "grainMids", s: 100 }, { k: "grainHighs", s: 100 }, { k: "printGrain", s: 100 },
  { k: "crossover", s: 100 }, { k: "crossoverHue", s: 1 }, { k: "mottle", s: 100 }, { k: "mottleFreeze", bool: true },
  { k: "halationHue", s: 100 }, { k: "flicker", s: 100 }, { k: "edgeColor", s: 100 }, { k: "rolloff", s: 100 },
  { k: "skinBright", s: 100 }, { k: "skinSat", s: 100 }, { k: "skinTint", s: 100 }, { k: "skinProtect", s: 100 },
  { k: "skinLine", s: 100 }, { k: "skinRange", s: 100 }, { k: "skinWarmth", s: 100 }, { k: "skinAuto", s: 100 },
  { k: "skinDeep", s: 100 }, { k: "cornerSoft", s: 100 }, { k: "distortion", s: 100 }, { k: "lensFalloff", s: 100 },
  { k: "flare", s: 100 }, { k: "mist", s: 100 }, { k: "mistSpread", s: 100 }, { k: "mistType", str: true },
  { k: "glow", s: 100 }, { k: "smear", s: 100 }, { k: "noise", s: 100 }, { k: "flash", s: 100 },
  { k: "dateStamp", bool: true }, { k: "dateCorner", str: true }, { k: "frame", str: true }, { k: "grade", grade: true },
  { k: "printNeg", str: true }, { k: "printStock", str: true }, { k: "push", s: 1 }, { k: "bleach", s: 100 },
  { k: "flashNeg", s: 100 }, { k: "flashPrint", s: 100 }, { k: "printDensity", s: 10 }, { k: "printR", s: 10 },
  { k: "printG", s: 10 }, { k: "printB", s: 10 },
];
if (FIELDS.length > 127) throw new Error("recipe code: too many fields for one tag byte");

/** Settings that belong to the photo, never to a recipe. */
export const PHOTO_KEYS = ["aspect", "cropZoom", "cropX", "cropY", "cropTurn", "straighten", "flipH", "flipV", "unbake", "sourceGain", "sceneKelvin", "sourceGamut", "stampDate", "skinAutoHue"] as const;

export class RecipeCodeError extends Error {
  constructor(message: string, readonly reason: "format" | "checksum" | "version" | "look") { super(message); }
}

/** The look as Kinora designs it: what a code's fields are measured against. */
export function recipeBaseline(look: string): LabParams {
  return { ...DEFAULT_PARAMS, ...pickLook(DEFAULT_PARAMS, look) } as LabParams;
}

// ---------------------------------------------------------------- bytes

export function crc16(bytes: Uint8Array): number {
  let crc = 0xffff;
  for (const b of bytes) {
    crc ^= b << 8;
    for (let i = 0; i < 8; i++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
  }
  return crc;
}

const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
function toB64url(b: Uint8Array): string {
  let out = "";
  for (let i = 0; i < b.length; i += 3) {
    const n = (b[i] << 16) | ((b[i + 1] ?? 0) << 8) | (b[i + 2] ?? 0);
    const chars = i + 2 < b.length ? 4 : i + 1 < b.length ? 3 : 2;
    for (let k = 0; k < chars; k++) out += B64[(n >> (18 - 6 * k)) & 63];
  }
  return out;
}
function fromB64url(s: string): Uint8Array | null {
  if (s.length % 4 === 1) return null;
  const out: number[] = [];
  for (let i = 0; i < s.length; i += 4) {
    const chunk = s.slice(i, i + 4);
    let n = 0;
    for (let k = 0; k < 4; k++) {
      const v = k < chunk.length ? B64.indexOf(chunk[k]) : 0;
      if (v < 0) return null;
      n = (n << 6) | v;
    }
    out.push((n >> 16) & 255);
    if (chunk.length > 2) out.push((n >> 8) & 255);
    if (chunk.length > 3) out.push(n & 255);
  }
  return new Uint8Array(out);
}

const ascii = (s: string) => Array.from(s, ch => ch.charCodeAt(0) & 0x7f);
const utf8 = (s: string) => Array.from(new TextEncoder().encode(s));

function pushVarint(out: number[], n: number) {
  let z = n >= 0 ? n * 2 : -n * 2 - 1; // zigzag
  while (z >= 0x80) { out.push((z % 0x80) | 0x80); z = Math.floor(z / 0x80); }
  out.push(z);
}
function pushBytes(out: number[], bytes: number[]) {
  if (bytes.length > 255) throw new Error("recipe code: value too long");
  out.push(bytes.length, ...bytes);
}

// ---------------------------------------------------------------- compare

const near = (a: number, b: number, s: number) => Math.round(a * s) === Math.round(b * s);
/** Numbers in a grade rounded to 3 decimals, keys sorted, so equal grades compare equal and stay short. */
function tidyGrade(g: unknown): unknown {
  if (Array.isArray(g)) return g.map(tidyGrade);
  if (g && typeof g === "object") {
    const o: Record<string, unknown> = {};
    for (const k of Object.keys(g as object).sort()) {
      const v = (g as Record<string, unknown>)[k];
      if (v !== undefined) o[k] = tidyGrade(v);
    }
    return o;
  }
  return typeof g === "number" ? Math.round(g * 1000) / 1000 : g;
}
const gradeJson = (g: Grade | undefined) => JSON.stringify(tidyGrade(g ?? {}));

// ---------------------------------------------------------------- encode

/** True when a code can carry this edit (any Kinora look; an imported or matched LUT can't travel as text). */
export const canEncode = (p: Pick<LabParams, "look">) => LOOKS.some(l => l.id === p.look);

/** The recipe code for a look and its settings. Throws for a look outside Kinora's library. */
export function encodeRecipe(params: Partial<LabParams> & { look: string }): string {
  const look = params.look;
  if (!canEncode(params)) throw new RecipeCodeError("Only Kinora looks have recipe codes. Share an imported or matched look as a .kinora file.", "look");
  const base = recipeBaseline(look) as unknown as Record<string, unknown>;
  const p = params as unknown as Record<string, unknown>;
  const out: number[] = [];
  // look id, with its prefix folded into one byte
  let pi = 0;
  for (let i = LOOK_PREFIXES.length - 1; i > 0; i--) if (look.startsWith(LOOK_PREFIXES[i])) { pi = i; break; }
  const rest = look.slice(LOOK_PREFIXES[pi].length);
  out.push(pi); pushBytes(out, ascii(rest));

  FIELDS.forEach((f, tag) => {
    const v = p[f.k], b = base[f.k];
    if ("grade" in f) {
      if (gradeJson(v as Grade | undefined) === gradeJson(b as Grade | undefined)) return;
      out.push(tag | 0x80); pushBytes(out, utf8(gradeJson(v as Grade | undefined)));
      return;
    }
    if (v === undefined) {
      if (b === undefined) return;
      out.push(tag | 0x80, 0); // unset
      return;
    }
    if ("str" in f) {
      if (v === b) return;
      out.push(tag | 0x80); pushBytes(out, ascii(String(v)));
    } else if ("bool" in f) {
      if (!!v === !!b && b !== undefined) return;
      out.push(tag); pushVarint(out, v ? 1 : 0);
    } else {
      const n = Number(v);
      if (!Number.isFinite(n)) return;
      if (typeof b === "number" && near(n, b, f.s)) return;
      out.push(tag); pushVarint(out, Math.round(n * f.s));
    }
  });

  const head = `K${RECIPE_CODE_VERSION}`;
  const crc = crc16(new Uint8Array([...ascii(head), ...out]));
  return head + toB64url(new Uint8Array([...out, crc >> 8, crc & 255]));
}

// ---------------------------------------------------------------- decode

export interface DecodedRecipe {
  /** The look's settings: baseline + the code's fields. Photo settings are not included. */
  params: LabParams;
  look: string;
  version: number;
  /** Fields from a newer Kinora that this version skipped. */
  skipped: number;
}

/** Pull a code out of pasted text: a bare code, or a link ending in /r/<code>. */
export function findCode(text: string): string | null {
  const t = text.trim();
  const m = t.match(/\/r\/(K[0-9][A-Za-z0-9_-]+)/) ?? t.match(/(?:^|[^A-Za-z0-9_-])(K[0-9][A-Za-z0-9_-]{4,})(?![A-Za-z0-9_-])/);
  return m ? m[1] : null;
}

const fail = (reason: RecipeCodeError["reason"]): never => {
  const msg = {
    format: "That doesn't look like a Kinora recipe code. Codes start with K1 and look like K1AXRva3lv…",
    checksum: "That code is incomplete or mistyped. Copy it again, all of it, and paste it here.",
    version: "That code was made with a newer Kinora. Update the app, then try it again.",
    look: "That code is for a look this version of Kinora doesn't have yet. Update the app, then try it again.",
  }[reason];
  throw new RecipeCodeError(msg, reason);
};

/** Decode a recipe code (or text containing one). Throws a RecipeCodeError with a friendly message. */
export function decodeRecipe(text: string): DecodedRecipe {
  const code = findCode(text);
  if (!code) return fail("format");
  const version = Number(code[1]);
  if (version > RECIPE_CODE_VERSION) return fail("version");
  if (version < 1) return fail("format");
  const bytes = fromB64url(code.slice(2));
  if (!bytes || bytes.length < 4) return fail("format");
  const body = bytes.subarray(0, bytes.length - 2);
  const crc = (bytes[bytes.length - 2] << 8) | bytes[bytes.length - 1];
  if (crc16(new Uint8Array([...ascii(code.slice(0, 2)), ...body])) !== crc) return fail("checksum");
  // Version 1 is the only layout so far; later versions add a branch here and keep this one.
  return decodeV1(body, version);
}

function decodeV1(b: Uint8Array, version: number): DecodedRecipe {
  let i = 0;
  const need = (n: number) => { if (i + n > b.length) fail("checksum"); };
  const byte = () => { need(1); return b[i++]; };
  const bytes = () => { const n = byte(); need(n); const s = b.subarray(i, i + n); i += n; return s; };
  const varint = () => {
    let z = 0, mul = 1;
    for (;;) { const x = byte(); z += (x & 0x7f) * mul; if (!(x & 0x80)) break; mul *= 0x80; if (mul > 2 ** 35) fail("format"); }
    return z % 2 === 0 ? z / 2 : -(z + 1) / 2;
  };
  const pi = byte();
  if (pi >= LOOK_PREFIXES.length) fail("version");
  const look = LOOK_PREFIXES[pi] + String.fromCharCode(...bytes());
  if (!LOOKS.some(l => l.id === look)) fail("look");
  const params = recipeBaseline(look) as unknown as Record<string, unknown>;
  let skipped = 0;
  while (i < b.length) {
    const t = byte(), tag = t & 0x7f, isBytes = !!(t & 0x80);
    const f = FIELDS[tag];
    if (isBytes) {
      const raw = bytes();
      if (!f) { skipped++; continue; }
      if (!raw.length && !("grade" in f)) { params[f.k] = undefined; continue; }
      if ("grade" in f) {
        try { const g = JSON.parse(new TextDecoder().decode(raw)); params.grade = g && Object.keys(g).length ? g : undefined; }
        catch { fail("format"); }
      } else params[f.k] = String.fromCharCode(...raw);
    } else {
      const n = varint();
      if (!f) { skipped++; continue; }
      if ("bool" in f) params[f.k] = n !== 0;
      else if ("s" in f) params[f.k] = n / f.s;
    }
  }
  for (const k of PHOTO_KEYS) delete params[k];
  return { params: params as unknown as LabParams, look, version, skipped };
}

/** The full patch that puts a decoded recipe on a photo: recipe settings, the photo's own settings kept, everything else cleared. */
export function recipePatch(current: LabParams, decoded: LabParams): Partial<LabParams> {
  const patch: Record<string, unknown> = {};
  for (const k of Object.keys(current)) patch[k] = undefined;
  Object.assign(patch, decoded);
  const cur = current as unknown as Record<string, unknown>;
  for (const k of PHOTO_KEYS) patch[k] = cur[k];
  return patch as Partial<LabParams>;
}

/** The shareable link for a code on this site. */
export function recipeLink(code: string, origin?: string): string {
  const here = typeof window !== "undefined" ? window.location.origin : "";
  // Inside the iPhone app the page's origin isn't a web address; links point at the website
  const o = origin ?? (/^https?:\/\//.test(here) ? here : "https://kinorafilm.com");
  return `${o}/r/${code}`;
}
