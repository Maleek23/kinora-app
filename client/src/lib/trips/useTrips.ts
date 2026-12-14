import { useEffect, useState } from "react";
import { gallery, type GalleryItem } from "@/lib/lab/gallery";
import { readSourceInfo } from "@/lib/lab/meta";
import { buildManualTrip, buildTrips, buildZoneTrips, homeOffsets, nearestCity, placeTrip, type Trip, type TripPhoto } from "./build";
import { madeTrips, namedPlaces, tripPins } from "./names";

/**
 * Trips for this device's photos. Photos imported before Trips existed are
 * read once (date and GPS, with exifr, in the browser) and the result is kept
 * on the photo, so the next visit is instant. Nothing leaves the device.
 */
export interface TripsState { trips: Trip[] | null; items: Map<string, GalleryItem>; scanned: number; total: number; located: number }

let cache: { trips: Trip[]; items: Map<string, GalleryItem>; located: number } | null = null;
let lastAll: GalleryItem[] | null = null;

/** Trips from GPS where photos have it, and from time zones where they don't; named places applied. */
async function assemble(all: GalleryItem[]) {
  const located = all.filter((i) => i.info?.at && typeof i.info.lat === "number" && typeof i.info.lng === "number");
  const photos: TripPhoto[] = located.map((i) => ({ id: i.id, at: i.info!.at!, tz: i.info!.tz, lat: i.info!.lat!, lng: i.info!.lng! }));
  const seen = new Set(photos.map((p) => p.id));
  const zoned = all.filter((i) => !seen.has(i.id) && i.info?.at).map((i) => ({ id: i.id, at: i.info!.at!, tz: i.info!.tz, cam: i.info!.model }));
  const { CITIES } = await import("./cities");
  const names = namedPlaces();
  const pins = tripPins();
  const zoneTrips = buildZoneTrips(zoned, homeOffsets()).map((t) => {
    // A named place, or (with no name yet) the nearest city to a pinned spot
    const p = pins[t.id] ?? {};
    const first = Object.values(p)[0];
    const city = names[t.id] ?? (first ? (() => { const c = nearestCity(first, CITIES, 200); return c ? { ...c } : null; })() : null);
    return city ? { ...placeTrip(t, city, p), zone: t.zone } : t;
  });
  // Trips the person made from picked photos (Library → Select → Make a trip)
  const byId = new Map(all.map((i) => [i.id, i]));
  const made = madeTrips().map((m) => {
    const its = m.ids.map((id) => byId.get(id)).filter(Boolean) as GalleryItem[];
    const loc = its.filter((i) => i.info?.at && typeof i.info.lat === "number" && typeof i.info.lng === "number").map((i) => ({ id: i.id, at: i.info!.at!, tz: i.info!.tz, lat: i.info!.lat!, lng: i.info!.lng! }));
    const dated = its.map((i) => ({ id: i.id, at: i.info?.at ?? new Date(i.created).toISOString().slice(0, 19) }));
    return buildManualTrip(m.id, m.title, loc, dated, CITIES);
  }).filter(Boolean) as Trip[];
  const trips = [...made, ...buildTrips(photos, CITIES), ...zoneTrips].sort((a, b) => b.start.localeCompare(a.start));
  return { trips, items: new Map(all.map((i) => [i.id, i])), located: photos.length };
}

export function useTrips(): TripsState {
  const [st, setSt] = useState<TripsState>(() => cache ? { ...cache, scanned: 0, total: 0 } : { trips: null, items: new Map(), scanned: 0, total: 0, located: 0 });
  useEffect(() => {
    let alive = true;
    (async () => {
      const all = (await gallery.list()).filter((i) => i.blob.type.startsWith("image/"));
      const todo = all.filter((i) => !i.info?.geo);
      if (alive) setSt((s) => ({ ...s, total: todo.length, scanned: 0 }));
      let k = 0;
      for (const it of todo) {
        if (!alive) return;
        // One unreadable photo (e.g. its file was lost) mustn't stop the rest; it's tried again next visit
        try {
          const info = await readSourceInfo(it.blob);
          it.info = { ...(it.info ?? {}), ...(info ?? {}), geo: true };
          await gallery.setInfo(it.id, it.info);
        } catch { /* skip */ }
        k++;
        if (alive && (k % 4 === 0 || k === todo.length)) setSt((s) => ({ ...s, scanned: k }));
      }
      lastAll = all;
      cache = await assemble(all);
      if (alive) setSt({ ...cache, scanned: k, total: todo.length });
    })().catch(() => alive && setSt((s) => ({ ...s, trips: s.trips ?? [] })));
    // A place named on a trip: rebuild from the photos already read
    const onChange = () => { if (lastAll) assemble(lastAll).then((c) => { cache = c; if (alive) setSt((s) => ({ ...s, ...c })); }); };
    window.addEventListener("kinora:trips-changed", onChange);
    return () => { alive = false; window.removeEventListener("kinora:trips-changed", onChange); };
  }, []);
  return st;
}

/** Forget the cached trips (after new imports or a batch develop). */
export function invalidateTrips() { cache = null; }

export const fmtRange = (a: string, b: string) => {
  const d = (s: string) => new Date(`${s}T12:00:00`);
  const o: Intl.DateTimeFormatOptions = { day: "numeric", month: "short" };
  if (a === b) return d(a).toLocaleDateString(undefined, { ...o, year: "numeric" });
  return `${d(a).toLocaleDateString(undefined, o)} – ${d(b).toLocaleDateString(undefined, { ...o, year: "numeric" })}`;
};
