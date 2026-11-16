import { useEffect, useState } from "react";

/**
 * Feature flags for work in progress (docs/design/prototype extras).
 *
 * A flag is on when this device turned it on in Me → Labs, or, with no
 * choice made here, when the build lists it: VITE_FLAGS="trips,guess".
 * Development builds turn every flag on so the work can be tried on a phone
 * over the LAN; production builds keep them off until VITE_FLAGS says so.
 */
export type Flag = "trips" | "guess";

export const FLAGS: { id: Flag; name: string; note: string }[] = [
  { id: "trips", name: "Trips", note: "Trips built from your photos' date and location, read on this device" },
  { id: "guess", name: "Guess the stock", note: "A daily game: five real renders, name the look" },
];

const KEY = "kinora.flags.v1";
const EVENT = "kinora:flags";

function buildDefaults(): Set<Flag> {
  const env = (import.meta as ImportMeta & { env?: Record<string, string | boolean | undefined> }).env ?? {};
  if (env.DEV) return new Set(FLAGS.map((f) => f.id));
  const list = String(env.VITE_FLAGS ?? "").split(",").map((s) => s.trim());
  return new Set(FLAGS.map((f) => f.id).filter((id) => list.includes(id)));
}

function overrides(): Partial<Record<Flag, boolean>> {
  try { return JSON.parse(localStorage.getItem(KEY) || "{}"); } catch { return {}; }
}

export function flagOn(id: Flag): boolean {
  const o = overrides()[id];
  return typeof o === "boolean" ? o : buildDefaults().has(id);
}

export function setFlag(id: Flag, on: boolean) {
  try { localStorage.setItem(KEY, JSON.stringify({ ...overrides(), [id]: on })); } catch { /* per visit */ }
  window.dispatchEvent(new Event(EVENT));
}

export function useFlag(id: Flag): boolean {
  const [on, setOn] = useState(() => flagOn(id));
  useEffect(() => {
    const f = () => setOn(flagOn(id));
    window.addEventListener(EVENT, f);
    window.addEventListener("storage", f);
    return () => { window.removeEventListener(EVENT, f); window.removeEventListener("storage", f); };
  }, [id]);
  return on;
}
