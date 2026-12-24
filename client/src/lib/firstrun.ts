/**
 * First run (onboarding at /start): what the person picked, kept on this
 * device. Vibe picks become favourite looks (so they come first in every
 * strip); the editor and camera choices preset Export; the plan choice is
 * remembered so Plans opens on it.
 */
import { prefs as lookPrefs, lookKey } from "@/lib/lab/looklib";
import { DEFAULT_PARAMS, LOOKS, type LabParams } from "@/lib/lab/pipeline";

export type Shoot = "iPhone" | "Android" | "DJI" | "Camera";
export type Editor = "CapCut" | "Resolve" | "Premiere" | "Final Cut" | "LumaFusion";
export type Lang = "en" | "ja";
export interface FirstRun {
  done: boolean;
  /** Look ids picked in "Pick your vibe", most liked first. */
  vibe: string[];
  shoot: Shoot[];
  editors: Editor[];
  lang: Lang | null;
  plan: "free" | "plus" | "pro";
  billing: "month" | "year";
  /** Soft-ask answers: on = asked the system, off = not now. */
  perms: Partial<Record<"photos" | "camera" | "notifications", "on" | "off">>;
}

const KEY = "kinora.firstrun.v1";
const EVENT = "kinora:firstrun";
const empty: FirstRun = { done: false, vibe: [], shoot: [], editors: [], lang: null, plan: "free", billing: "year", perms: {} };

export function readFirstRun(): FirstRun {
  try { return { ...empty, ...JSON.parse(localStorage.getItem(KEY) || "{}") }; } catch { return { ...empty }; }
}

export function writeFirstRun(patch: Partial<FirstRun>): FirstRun {
  const next = { ...readFirstRun(), ...patch };
  try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* storage blocked: lasts this visit */ }
  if (typeof window !== "undefined") window.dispatchEvent(new Event(EVENT));
  return next;
}

export const onboarded = () => readFirstRun().done;

/** Pin the vibe's looks as favourites (adds only; never un-favourites). */
export function pinLooks(ids: string[]) {
  const have = new Set(lookPrefs.get().favs);
  for (const id of ids) { const k = lookKey.builtin(id); if (!have.has(k)) lookPrefs.toggleFav(k); }
}

/** The look a newly opened photo starts in: the first look picked in onboarding, else the house look. */
export function startLook(fr: Pick<FirstRun, "vibe"> = readFirstRun()): string {
  return fr.vibe.find(id => LOOKS.some(l => l.id === id)) ?? DEFAULT_PARAMS.look;
}
/** Starting settings for a newly opened photo (the house defaults in the person's first look). */
/** A newly imported photo: the first look, with auto balance on (the photo's own cast and exposure eased first). */
export const startParams = (): LabParams => ({ ...DEFAULT_PARAMS, look: startLook(), autoBalance: 1 });

/** The starter looks in the look strip's "For you" set, after the person's own favourites. */
export const STARTER_LOOKS = ["kinora-k1", "film-160s", "film-g200", "film-500t", "film-e100", "film-m250"];

/** Export's starting LUT target from what the person edits and shoots with (index into the knob). */
export function defaultExportTarget(fr: Pick<FirstRun, "editors" | "shoot"> = readFirstRun()): number {
  if (fr.editors.includes("Resolve")) return fr.shoot.includes("DJI") ? 3 : 1;
  if (fr.editors.includes("Final Cut") && fr.shoot.includes("iPhone")) return 2;
  return 0;
}

/** The language to lead with: the person's choice, else the browser's. */
export function preferredLang(): Lang {
  const l = readFirstRun().lang;
  if (l) return l;
  return typeof navigator !== "undefined" && /^ja\b/i.test(navigator.language || "") ? "ja" : "en";
}

export { EVENT as FIRSTRUN_EVENT };
