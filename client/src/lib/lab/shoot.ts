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
  /** ラボ時間: how long the finished roll spends at the lab before it can be seen. Unset = now. */
  labTime?: LabTime;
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
  start(look: string, lookName: string, size: 24 | 36, seeAfter: boolean, surprise: boolean, labTime: LabTime = labPrefs.get()): Roll {
    const d = new Date();
    const r: Roll = {
      id: `roll-${d.getTime().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      name: `${lookName} · ${d.toLocaleDateString(undefined, { month: "short", day: "numeric" })}`,
      look, surprise, size, count: 0, seeAfter, started: d.getTime(), labTime,
    };
    rolls.save(r);
    return r;
  },
};

// ---------------------------------------------------------------- ラボ時間 (lab time)

/**
 * An optional wait between finishing a roll and seeing it, like dropping film
 * at a lab: now, an hour, or overnight (ready at 7:00 the next morning, local
 * time). It's free and stays free: there is no paid skip, and "Develop now" is
 * always one tap away for anyone who changes their mind.
 */
export type LabTime = "now" | "1h" | "overnight";
export const LAB_TIMES: LabTime[] = ["now", "1h", "overnight"];
/** The hour an overnight roll is ready, local time. */
export const LAB_MORNING_HOUR = 7;

const LAB_KEY = "kinora.labTime";
export const labPrefs = {
  get(): LabTime { try { const v = localStorage.getItem(LAB_KEY); return (LAB_TIMES as string[]).includes(v ?? "") ? v as LabTime : "now"; } catch { return "now"; } },
  set(t: LabTime) { try { localStorage.setItem(LAB_KEY, t); } catch { /* per visit */ } },
};

/** When a roll finished at `finished` (ms) comes back from the lab. Overnight: the next 7:00 local after it (today's, if it's before 7). */
export function labReadyAt(t: LabTime | undefined, finished: number): number {
  if (t === "1h") return finished + 3600_000;
  if (t === "overnight") {
    const d = new Date(finished);
    const ready = new Date(d.getFullYear(), d.getMonth(), d.getDate(), LAB_MORNING_HOUR, 0, 0, 0);
    if (ready.getTime() <= finished) ready.setDate(ready.getDate() + 1); // setDate keeps 7:00 across DST changes
    return ready.getTime();
  }
  return finished;
}

/** A roll as the lab knows it (IndexedDB, next to the gallery). */
export interface LabRoll {
  id: string;
  name: string;
  look: string;
  size: 24 | 36;
  count: number;
  labTime: LabTime;
  started: number;
  /** Set when the last frame is shot or the roll is ended early. */
  finishedAt?: number;
  /** When it can be seen. Set with finishedAt; "Develop now" moves it to that moment. */
  readyAt?: number;
  /** "Develop now" was used. */
  developedEarly?: boolean;
  /** The ready notification has been shown. */
  notified?: boolean;
}

export type RollStage = "shooting" | "lab" | "developed";
/**
 * Where a roll is. A roll with no wait (or no record: rolls from before lab
 * time) is always developed, frame by frame as it's shot, as before.
 */
export function rollStage(r: LabRoll | undefined | null, now: number): RollStage {
  if (!r || r.labTime === "now") return "developed";
  if (!r.finishedAt) return "shooting";
  return (r.readyAt ?? r.finishedAt) > now ? "lab" : "developed";
}
/** Frames of a roll stay out of sight (no thumbnails) until it's developed. */
export const rollHidden = (r: LabRoll | undefined | null, now: number) => rollStage(r, now) !== "developed";

/** A roll record from a roll being shot. */
export const labRollFrom = (r: Roll): LabRoll => ({ id: r.id, name: r.name, look: r.look, size: r.size, count: r.count, labTime: r.labTime ?? "now", started: r.started });
/** The roll leaves the camera now: when it was finished and when it's ready. */
export const finishLabRoll = (r: LabRoll, now: number): LabRoll => ({ ...r, finishedAt: now, readyAt: labReadyAt(r.labTime, now) });
/** "Develop now": the escape hatch, always free. */
export const developNow = (r: LabRoll, now: number): LabRoll => ({ ...r, finishedAt: r.finishedAt ?? now, readyAt: now, developedEarly: true });

/** "42 min", "1 h 05 min", "under a minute": time left until `readyAt`. */
export function labCountdown(readyAt: number, now: number): string {
  const ms = readyAt - now;
  if (ms <= 0) return "ready";
  const min = Math.ceil(ms / 60_000);
  if (min <= 1) return "under a minute";
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60), m = min % 60;
  return m ? `${h} h ${String(m).padStart(2, "0")} min` : `${h} h`;
}
/** "today at 7:00", "tomorrow at 7:00", or a weekday for anything further. */
export function labReadyLabel(readyAt: number, now: number): string {
  const d = new Date(readyAt), n = new Date(now);
  const time = d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
  const day = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((day(d) - day(n)) / 86400_000);
  return diff <= 0 ? `today at ${time}` : diff === 1 ? `tomorrow at ${time}` : `${d.toLocaleDateString(undefined, { weekday: "long" })} at ${time}`;
}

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
