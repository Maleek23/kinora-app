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

// ---------------------------------------------------------------- exact spots

const PINS = "kinora.trips.pins.v1";
export type Pins = Record<string, Record<string, { lat: number; lng: number }>>; // tripId -> day -> spot

export function tripPins(): Pins {
  try { return JSON.parse(localStorage.getItem(PINS) || "{}") as Pins; } catch { return {}; }
}

/** The exact spot for one day of a trip (or null to remove it). */
export function pinTripDay(tripId: string, day: string, spot: { lat: number; lng: number } | null) {
  const all = tripPins();
  const t = { ...(all[tripId] ?? {}) };
  if (spot) t[day] = { lat: +spot.lat.toFixed(6), lng: +spot.lng.toFixed(6) }; else delete t[day];
  all[tripId] = t;
  try { localStorage.setItem(PINS, JSON.stringify(all)); } catch { /* private mode */ }
  window.dispatchEvent(new Event("kinora:trips-changed"));
}

// ---------------------------------------------------------------- trips people made

const MADE = "kinora.trips.made.v1";
export interface MadeTrip { id: string; title: string; ids: string[]; created: number }

export function madeTrips(): MadeTrip[] {
  try { return JSON.parse(localStorage.getItem(MADE) || "[]") as MadeTrip[]; } catch { return []; }
}

/** Save a trip from picked photos; returns its id. */
export function makeTrip(title: string, ids: string[]): string {
  const id = `m-${Date.now().toString(36)}`;
  const all = madeTrips();
  all.unshift({ id, title: title.trim().slice(0, 60), ids: [...new Set(ids)], created: Date.now() });
  try { localStorage.setItem(MADE, JSON.stringify(all)); } catch { /* private mode: lasts for this visit */ }
  window.dispatchEvent(new Event("kinora:trips-changed"));
  return id;
}

export function deleteMadeTrip(id: string) {
  try { localStorage.setItem(MADE, JSON.stringify(madeTrips().filter((t) => t.id !== id))); } catch { /* private mode */ }
  window.dispatchEvent(new Event("kinora:trips-changed"));
}
