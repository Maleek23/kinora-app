/**
 * Shoot modes shared by the browser and iPhone cameras: the roll you're
 * shooting (persists across reloads), the light meter, and tactile feedback.
 */

// ---------------------------------------------------------------- roll

export interface Roll {
  id: string;
  name: string;
  /** Look id every frame on the roll develops with. */
  look: string;
  /** Picked at random ("Surprise me") rather than chosen. */
  surprise: boolean;
  size: 24 | 36;
  /** Frames shot so far. */
  count: number;
  /** "See it after": the viewfinder stays neutral, like loading a film you can't preview. */
  seeAfter: boolean;
  started: number;
}

const ROLL_KEY = "kinora.roll";

export const rolls = {
  current(): Roll | null {
    try { const r = JSON.parse(localStorage.getItem(ROLL_KEY) ?? "null"); return r && typeof r.id === "string" ? r : null; }
    catch { return null; }
  },
  save(r: Roll | null) {
    try { r ? localStorage.setItem(ROLL_KEY, JSON.stringify(r)) : localStorage.removeItem(ROLL_KEY); } catch { /* storage blocked */ }
  },
  start(look: string, lookName: string, size: 24 | 36, seeAfter: boolean, surprise: boolean): Roll {
    const d = new Date();
    const r: Roll = {
      id: `roll-${d.getTime().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      name: `${lookName} · ${d.toLocaleDateString(undefined, { month: "short", day: "numeric" })}`,
      look, surprise, size, count: 0, seeAfter, started: d.getTime(),
    };
    rolls.save(r);
    return r;
  },
};

/** A random look id from the ones that aren't hidden. */
export const surpriseLook = (ids: string[]): string => ids[Math.floor(Math.random() * ids.length)] ?? "kinora-k1";

// ---------------------------------------------------------------- light meter

export interface MeterReading {
  /** Scene brightness relative to a correctly exposed mid grey, in stops (0 = right on). */
  stops: number;
  /** Fraction of the frame that's clipped white. */
  clipped: number;
  /** Zone (0–10, V = mid grey) of the metered point, when one is set. */
  zone: number | null;
}

const lin = (v: number) => { const c = v / 255; return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); };
const LIN = Array.from({ length: 256 }, (_, i) => lin(i));

/**
 * Meter a small RGBA frame the way an averaging meter does: the log-average
 * luminance against 18% grey. `point` (0–1, 0–1) also returns the zone there.
 */
export function meterFrame(data: Uint8ClampedArray, w: number, h: number, point?: [number, number] | null): MeterReading {
  let logSum = 0, n = 0, clip = 0;
  for (let i = 0; i < data.length; i += 4) {
    const y = 0.2126 * LIN[data[i]] + 0.7152 * LIN[data[i + 1]] + 0.0722 * LIN[data[i + 2]];
    logSum += Math.log2(Math.max(y, 1e-4)); n++;
    if (data[i] > 250 && data[i + 1] > 250 && data[i + 2] > 250) clip++;
  }
  const stops = n ? logSum / n - Math.log2(0.18) : 0;
  let zone: number | null = null;
  if (point) {
    // Average a small patch around the point so one noisy pixel doesn't decide it
    const cx = Math.round(point[0] * (w - 1)), cy = Math.round(point[1] * (h - 1));
    let s = 0, k = 0;
    for (let y = Math.max(0, cy - 1); y <= Math.min(h - 1, cy + 1); y++) for (let x = Math.max(0, cx - 1); x <= Math.min(w - 1, cx + 1); x++) {
      const i = (y * w + x) * 4;
      s += 0.2126 * LIN[data[i]] + 0.7152 * LIN[data[i + 1]] + 0.0722 * LIN[data[i + 2]]; k++;
    }
    zone = Math.max(0, Math.min(10, Math.round(Math.log2(Math.max(s / k, 1e-4) / 0.18) + 5)));
  }
  return { stops, clipped: n ? clip / n : 0, zone };
}

// ---------------------------------------------------------------- tactile feedback

const CLICK_KEY = "kinora.shootClick";
export const clickSound = {
  enabled(): boolean { try { return localStorage.getItem(CLICK_KEY) === "1"; } catch { return false; } },
  set(on: boolean) { try { localStorage.setItem(CLICK_KEY, on ? "1" : "0"); } catch { /* ignore */ } },
};

let audio: AudioContext | null = null;
/** A detent: a short vibration where the device supports it, and an optional soft click. */
export function tick(strong = false) {
  try { navigator.vibrate?.(strong ? 14 : 6); } catch { /* not supported */ }
  if (!clickSound.enabled()) return;
  try {
    audio ??= new AudioContext();
    const t = audio.currentTime, o = audio.createOscillator(), g = audio.createGain();
    o.type = "square"; o.frequency.value = strong ? 1800 : 2600;
    g.gain.setValueAtTime(strong ? 0.05 : 0.025, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.025);
    o.connect(g).connect(audio.destination); o.start(t); o.stop(t + 0.03);
  } catch { /* audio blocked */ }
}

// ---------------------------------------------------------------- reel + diary

/** Local calendar day, YYYY-MM-DD (sorts as text). */
export const dayKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
/** "Mon 3 Nov" for a day key. */
export const dayLabel = (key: string) => {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" });
};

/** The one diary everyone has: clips saved with this id, one per day. */
export const DIARY_ID = "diary";

const LEN_KEY = "kinora.clipLength", DIARY_KEY = "kinora.diaryMode";
export const reelPrefs = {
  /** Clip length preset in seconds: recording stops on its own at this length. */
  length(): 1 | 2 | 3 | 4 { try { const n = Number(localStorage.getItem(LEN_KEY)); return (n >= 1 && n <= 4 ? n : 3) as 1 | 2 | 3 | 4; } catch { return 3; } },
  setLength(n: 1 | 2 | 3 | 4) { try { localStorage.setItem(LEN_KEY, String(n)); } catch { /* ignore */ } },
  diary(): boolean { try { return localStorage.getItem(DIARY_KEY) === "1"; } catch { return false; } },
  setDiary(on: boolean) { try { localStorage.setItem(DIARY_KEY, on ? "1" : "0"); } catch { /* ignore */ } },
};
