/**
 * Drops: a small, named set of looks featured at the front of the look picker for a while
 * (a season, a trend, wedding season). Changing the drop means editing DROPS below and
 * nothing else: the picker reads it. When no drop is running, the launch drop shows.
 *
 * Same naming rule as kits.ts: plain words, no film-brand names.
 */
import { LOOKS, type Stock } from "./pipeline";

export interface Drop {
  /** Unique, stays the same for the life of the drop */
  id: string;
  /** The chip's label: short and plain ("Party season") */
  name: string;
  /** One line under the name, where there's room */
  note?: string;
  /** Look IDs, in the order they're shown */
  looks: string[];
  /** First and last day it runs, as YYYY-MM-DD in the person's own time zone. Leave both out for always. */
  from?: string;
  until?: string;
}

/** Shown whenever no dated drop is running: five looks that cover most of what people ask for. */
export const LAUNCH_DROP: Drop = {
  id: "launch",
  name: "Start here",
  note: "Five looks to begin with",
  looks: ["style-y2k-flash", "body-pocket-ccd", "film-p400", "film-500t", "style-cine-vlog"],
};

/** Dated drops, first match wins. Edit this list to change what's featured. */
export const DROPS: Drop[] = [
  {
    id: "party-2026",
    name: "Party season",
    note: "Flash and night looks for the holidays",
    looks: ["style-y2k-flash", "body-c35-flash", "body-disposable", "style-neon-night", "film-500t", "style-tokyo-night-print"],
    from: "2026-12-15",
    until: "2027-01-08",
  },
];

const DAY = /^\d{4}-\d{2}-\d{2}$/;
/** The person's local date as YYYY-MM-DD. */
const localDay = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

/** Problems with a list of drops: unknown looks, bad or reversed dates, empty or repeated drops. [] when it's fine. */
export function dropProblems(drops: Drop[], known: ReadonlySet<string> = new Set(LOOKS.map(l => l.id))): string[] {
  const out: string[] = [];
  const ids = new Set<string>();
  for (const d of [LAUNCH_DROP, ...drops]) {
    if (ids.has(d.id)) out.push(`${d.id}: the id is used twice`);
    ids.add(d.id);
    if (!d.name.trim()) out.push(`${d.id}: no name`);
    if (!d.looks.length) out.push(`${d.id}: no looks`);
    for (const l of d.looks) if (!known.has(l)) out.push(`${d.id}: unknown look "${l}"`);
    if (new Set(d.looks).size !== d.looks.length) out.push(`${d.id}: a look is listed twice`);
    for (const k of ["from", "until"] as const) if (d[k] !== undefined && !DAY.test(d[k]!)) out.push(`${d.id}: ${k} must be YYYY-MM-DD`);
    if (d.from && d.until && d.from > d.until) out.push(`${d.id}: ends before it starts`);
  }
  return out;
}

/** The drop running on this date: the first dated drop whose days cover it, otherwise the launch drop. */
export function activeDrop(now: Date = new Date(), drops: Drop[] = DROPS): Drop {
  const day = localDay(now);
  return drops.find(d => (!d.from || d.from <= day) && (!d.until || day <= d.until)) ?? LAUNCH_DROP;
}

/** A drop's looks, in its order (unknown IDs are dropped here and caught by the tests). */
export const dropLooks = (d: Drop): Stock[] =>
  d.looks.map(id => LOOKS.find(l => l.id === id)).filter((l): l is Stock => !!l);
