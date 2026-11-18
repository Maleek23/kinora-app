/** Places people named for trips found from time zones (on this device only). */
import type { City } from "./cities";

const KEY = "kinora.trips.places.v1";
type Named = Record<string, City>;

export function namedPlaces(): Named {
  try { return JSON.parse(localStorage.getItem(KEY) || "{}") as Named; } catch { return {}; }
}

export function nameTripPlace(tripId: string, city: City | null) {
  const all = namedPlaces();
  if (city) all[tripId] = city; else delete all[tripId];
  try { localStorage.setItem(KEY, JSON.stringify(all)); } catch { /* private mode: lasts for this visit */ }
  window.dispatchEvent(new Event("kinora:trips-changed"));
}

/** Cities whose name starts with (then contains) the query, biggest-first order as listed. */
export function searchCities(cities: City[], q: string, max = 6): City[] {
  const s = q.trim().toLowerCase();
  if (s.length < 2) return [];
  const starts = cities.filter((c) => c.n.toLowerCase().startsWith(s));
  const has = cities.filter((c) => !c.n.toLowerCase().startsWith(s) && c.n.toLowerCase().includes(s));
  return [...starts, ...has].slice(0, max);
}
