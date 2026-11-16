/**
 * What a photo says about itself: camera, exposure, colour profile, the light
 * the camera balanced for, and whether it carries an HDR gain map. Read once on
 * import and stored with the gallery item.
 *
 * exifr (MIT) parses EXIF/ICC/XMP; Apple's MakerNote is decoded here for the two
 * tags that matter to grading: 0x002D ColorTemperature (the camera's estimate of
 * the scene light, in kelvin) and 0x0021 HDRHeadroom (present when the photo has
 * an Apple HDR gain map). Tag meanings follow exiftool's Apple tag table.
 */

export interface SourceInfo {
  make?: string; model?: string; lens?: string; software?: string;
  iso?: number; exposureTime?: number; fNumber?: number; brightness?: number;
  /** ICC profile name, e.g. "Display P3" or "sRGB IEC61966-2.1". */
  profile?: string;
  gamut?: "srgb" | "p3" | "other";
  /** Camera's estimate of the scene light (kelvin), from Apple's MakerNote. */
  kelvin?: number;
  /** HDR gain map present (Apple MakerNote headroom, or XMP gain-map tags). */
  gainMap?: boolean;
  /** When the photo was taken, "YYYY-MM-DD" (EXIF DateTimeOriginal), for the date stamp. */
  taken?: string;
  /** Local wall-clock time it was taken, "YYYY-MM-DDTHH:mm:ss" (for Trips' days). */
  at?: string;
  /** EXIF OffsetTimeOriginal, e.g. "+09:00", when the camera wrote one. */
  tz?: string;
  /** Where it was taken (EXIF GPS), read on this device. */
  lat?: number; lng?: number;
  /** Set once Trips has read this file's date and location. */
  geo?: boolean;
}

function appleMakerNote(b: Uint8Array): { kelvin?: number; headroom?: boolean } {
  if (b.length < 16 || String.fromCharCode(...b.subarray(0, 9)) !== "Apple iOS") return {};
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const le = b[12] === 0x49; // "II" little-endian, "MM" big-endian
  const n = dv.getUint16(14, le), out: { kelvin?: number; headroom?: boolean } = {};
  for (let i = 0; i < n && 16 + i * 12 + 12 <= b.length; i++) {
    const o = 16 + i * 12, tag = dv.getUint16(o, le), type = dv.getUint16(o + 2, le);
    if (tag === 0x2d && (type === 9 || type === 4)) {
      const k = type === 9 ? dv.getInt32(o + 8, le) : dv.getUint32(o + 8, le);
      if (k >= 1500 && k <= 15000) out.kelvin = k;
    }
    if (tag === 0x21) out.headroom = true;
  }
  return out;
}

/** EXIF dates come back as Dates read in the browser's zone; their local fields are the camera's wall clock. */
function wallTime(d: unknown): string | undefined {
  if (!(d instanceof Date) || Number.isNaN(d.getTime())) return undefined;
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}
/** A GPS coordinate, or nothing for 0,0 and out-of-range values (cameras write 0,0 with no fix). */
function coord(v: unknown, max: number): number | undefined {
  return typeof v === "number" && Number.isFinite(v) && Math.abs(v) <= max && Math.abs(v) > 1e-6 ? v : undefined;
}

export async function readSourceInfo(blob: Blob): Promise<SourceInfo | null> {
  try {
    const { default: exifr } = await import("exifr");
    const m = await exifr.parse(blob, { tiff: true, exif: true, icc: true, xmp: true, makerNote: true, mergeOutput: true, translateValues: true, gps: true });
    if (!m) return null;
    const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : undefined);
    const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : undefined);
    const profile = str(m.ProfileDescription) ?? str(m.ICCProfileDescription);
    const gamut: SourceInfo["gamut"] = profile ? (/p3/i.test(profile) ? "p3" : /srgb/i.test(profile) ? "srgb" : "other") : undefined;
    const mn = m.makerNote instanceof Uint8Array ? appleMakerNote(m.makerNote) : {};
    const xmpGain = Object.keys(m).some(k => /hdrgm|gainmap|HDRGainMap/i.test(k));
    const info: SourceInfo = {
      make: str(m.Make), model: str(m.Model), lens: str(m.LensModel), software: str(m.Software),
      iso: num(m.ISO) ?? num(Array.isArray(m.ISO) ? m.ISO[0] : undefined), exposureTime: num(m.ExposureTime), fNumber: num(m.FNumber), brightness: num(m.BrightnessValue),
      profile, gamut, kelvin: mn.kelvin, gainMap: mn.headroom || xmpGain || undefined,
      taken: takenDate(m.DateTimeOriginal ?? m.CreateDate),
      at: wallTime(m.DateTimeOriginal ?? m.CreateDate),
      tz: str(m.OffsetTimeOriginal) ?? str(m.OffsetTime),
      lat: coord(m.latitude, 90), lng: coord(m.longitude, 180),
      geo: true,
    };
    return Object.entries(info).some(([k, v]) => k !== "geo" && v !== undefined) ? info : null;
  } catch {
    return null; // unknown format or no metadata: grade without it
  }
}

/** One line for the editor, e.g. "iPhone 12 Pro · ISO 32 · 1/5556 s · f/1.6 · Display P3 · HDR gain map". */
export function describeSource(i: SourceInfo): string {
  const parts: string[] = [];
  if (i.model) parts.push(i.make && !i.model.startsWith(i.make) ? `${i.make} ${i.model}` : i.model);
  if (i.iso) parts.push(`ISO ${Math.round(i.iso)}`);
  if (i.exposureTime) parts.push(i.exposureTime >= 1 ? `${+i.exposureTime.toFixed(1)} s` : `1/${Math.round(1 / i.exposureTime)} s`);
  if (i.fNumber) parts.push(`f/${+i.fNumber.toFixed(1)}`);
  if (i.profile) parts.push(i.gamut === "p3" ? "Display P3" : i.profile);
  if (i.kelvin) parts.push(`${Math.round(i.kelvin / 100) * 100} K light`);
  if (i.gainMap) parts.push("HDR gain map");
  return parts.join(" · ");
}

function takenDate(v: unknown): string | undefined {
  if (v instanceof Date && !isNaN(v.getTime())) return `${v.getFullYear()}-${String(v.getMonth() + 1).padStart(2, "0")}-${String(v.getDate()).padStart(2, "0")}`;
  if (typeof v === "string") { const m = /^(\d{4})[:-](\d{2})[:-](\d{2})/.exec(v); if (m) return `${m[1]}-${m[2]}-${m[3]}`; }
  return undefined;
}
