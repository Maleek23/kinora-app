import type { City } from "./cities";

/**
 * Trips from photos' own date and location (docs/design/specs/IA-SPEC.md, Trips).
 * Pure and synchronous, so it runs on the device and is unit tested:
 *   1. Home: the ~25 km cell holding most photos, when there's a clear one.
 *      Photos within 100 km of home are everyday life, not a trip.
 *   2. Trips: the rest, in time order, broken by gaps of more than 36 hours.
 *   3. Days: local calendar days (the camera's wall clock).
 *   4. Places: consecutive photos within ~300 m and 45 minutes.
 *   5. Names: the nearest city in the offline list, within 80 km.
 */

export interface TripPhoto { id: string; at: string; tz?: string; lat: number; lng: number }
export interface Place { lat: number; lng: number; start: string; end: string; day: string; ids: string[]; name: string; country: string }
export interface TripDay { day: string; ids: string[]; places: number[] }
export interface Trip {
  id: string; title: string; sub: string;
  start: string; end: string;
  days: TripDay[]; places: Place[]; ids: string[];
  /** Found from the photos' time zone (no GPS in them): the zone, e.g. "+09:00". */
  zone?: string;
}

export const TRIP_GAP_H = 36;
export const HOME_KM = 100;
export const PLACE_M = 300;
export const PLACE_MIN = 45;
export const MIN_PHOTOS = 3;

const R = 6371;
export function km(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const toR = Math.PI / 180, dLat = (b.lat - a.lat) * toR, dLng = (b.lng - a.lng) * toR;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * toR) * Math.cos(b.lat * toR) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Absolute time in ms: the wall clock minus its offset when the camera wrote one. */
export function epoch(p: Pick<TripPhoto, "at" | "tz">): number {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})/.exec(p.at);
  if (!m) return NaN;
  const t = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]);
  const o = p.tz ? /^([+-])(\d{2}):?(\d{2})$/.exec(p.tz) : null;
  return o ? t - (o[1] === "-" ? -1 : 1) * (+o[2] * 60 + +o[3]) * 60000 : t;
}

export function nearestCity(p: { lat: number; lng: number }, cities: City[], maxKm = 80): City | null {
  let best: City | null = null, bd = maxKm;
  for (const c of cities) { const d = km(p, c); if (d < bd) { bd = d; best = c; } }
  return best;
}

const fmtCoord = (p: { lat: number; lng: number }) =>
  `${Math.abs(p.lat).toFixed(2)}° ${p.lat >= 0 ? "N" : "S"}, ${Math.abs(p.lng).toFixed(2)}° ${p.lng >= 0 ? "E" : "W"}`;

function homeOf(ps: TripPhoto[]): { lat: number; lng: number } | null {
  if (ps.length < 10) return null;
  const cells = new Map<string, TripPhoto[]>();
  for (const p of ps) { const k = `${Math.round(p.lat * 4)}|${Math.round(p.lng * 4)}`; (cells.get(k) ?? cells.set(k, []).get(k)!).push(p); }
  const top = [...cells.values()].sort((a, b) => b.length - a.length)[0];
  if (top.length < ps.length * 0.3) return null;
  return { lat: top.reduce((s, p) => s + p.lat, 0) / top.length, lng: top.reduce((s, p) => s + p.lng, 0) / top.length };
}

export function buildTrips(photos: TripPhoto[], cities: City[]): Trip[] {
  const ps = photos
    .filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lng) && Number.isFinite(epoch(p)))
    .map((p) => ({ ...p, t: epoch(p) }))
    .sort((a, b) => a.t - b.t || a.id.localeCompare(b.id));
  const home = homeOf(ps);
  const away = home ? ps.filter((p) => km(p, home) > HOME_KM) : ps;

  const segs: (typeof away)[] = [];
  for (const p of away) {
    const cur = segs[segs.length - 1];
    if (cur && p.t - cur[cur.length - 1].t <= TRIP_GAP_H * 3600000) cur.push(p); else segs.push([p]);
  }

  return segs.filter((s) => s.length >= MIN_PHOTOS).map((seg) => tripOf(seg, cities)).reverse(); // newest trip first
}

/** One trip from photos in time order: places, days and a title. */
function tripOf(seg: (TripPhoto & { t: number })[], cities: City[]): Trip {
  {
    const places: Place[] = [];
    let cur: (typeof seg) = [];
    const close = () => {
      if (!cur.length) return;
      const lat = cur.reduce((s, p) => s + p.lat, 0) / cur.length, lng = cur.reduce((s, p) => s + p.lng, 0) / cur.length;
      // A city within 80 km names the place; failing that "Near" the closest one within 250 km; only then coordinates
      const c = nearestCity({ lat, lng }, cities), near = c ? null : nearestCity({ lat, lng }, cities, 250);
      places.push({ lat, lng, start: cur[0].at, end: cur[cur.length - 1].at, day: cur[0].at.slice(0, 10), ids: cur.map((p) => p.id), name: c?.n ?? (near ? `Near ${near.n}` : fmtCoord({ lat, lng })), country: (c ?? near)?.c ?? "" });
      cur = [];
    };
    for (const p of seg) {
      if (cur.length) {
        const lat = cur.reduce((s, q) => s + q.lat, 0) / cur.length, lng = cur.reduce((s, q) => s + q.lng, 0) / cur.length;
        const last = cur[cur.length - 1];
        if (km(p, { lat, lng }) * 1000 > PLACE_M || p.t - last.t > PLACE_MIN * 60000 || p.at.slice(0, 10) !== last.at.slice(0, 10)) close();
      }
      cur.push(p);
    }
    close();

    const days: TripDay[] = [];
    places.forEach((pl, i) => {
      let d = days.find((x) => x.day === pl.day);
      if (!d) { d = { day: pl.day, ids: [], places: [] }; days.push(d); }
      d.ids.push(...pl.ids); d.places.push(i);
    });

    // Title: the one or two places with the most photos; a whole country when there are many
    const byName = new Map<string, number>(), countries = new Map<string, number>();
    for (const pl of places) {
      if (pl.country) { byName.set(pl.name, (byName.get(pl.name) ?? 0) + pl.ids.length); countries.set(pl.country, (countries.get(pl.country) ?? 0) + pl.ids.length); }
    }
    const names = [...byName.entries()].sort((a, b) => b[1] - a[1]).map(([n]) => n);
    const cs = [...countries.entries()].sort((a, b) => b[1] - a[1]).map(([n]) => n);
    const title = !names.length ? "A trip" : names.length > 3 && cs.length === 1 ? cs[0] : names.slice(0, 2).join(" & ");
    return {
      id: `t-${seg[0].id}`, title, sub: cs.join(" · "),
      start: seg[0].at.slice(0, 10), end: seg[seg.length - 1].at.slice(0, 10),
      days, places, ids: seg.map((p) => p.id),
    };
  }
}

/**
 * A trip the person made from photos they picked (Library → Select → Make a
 * trip). Photos with a location become places; the rest still count on their day.
 */
export function buildManualTrip(id: string, title: string, located: TripPhoto[], dated: { id: string; at: string }[], cities: City[]): Trip | null {
  const ps = located.filter((p) => Number.isFinite(epoch(p))).map((p) => ({ ...p, t: epoch(p) })).sort((a, b) => a.t - b.t || a.id.localeCompare(b.id));
  const base: Trip = ps.length ? tripOf(ps, cities) : { id, title, sub: "", start: "", end: "", days: [], places: [], ids: [] };
  const extra = dated.filter((d) => /^\d{4}-\d{2}-\d{2}/.test(d.at) && !base.ids.includes(d.id));
  for (const d of extra) {
    const day = d.at.slice(0, 10);
    let td = base.days.find((x) => x.day === day);
    if (!td) { td = { day, ids: [], places: [] }; base.days.push(td); }
    td.ids.push(d.id);
  }
  base.days.sort((a, b) => a.day.localeCompare(b.day));
  const ids = [...base.ids, ...extra.map((d) => d.id)];
  if (!ids.length) return null;
  const allDays = base.days.map((d) => d.day);
  return { ...base, id, title: title || base.title, ids, start: allDays[0] ?? base.start, end: allDays[allDays.length - 1] ?? base.end };
}

// ---------------------------------------------------------------- trips from time zones

/**
 * Many cameras record no position (no GPS, or 0,0 with no fix) but do record
 * the time zone they were set to. A run of photos in a zone that isn't home is
 * a trip too; the person can then say where it was (see placeTrip).
 */
export interface ZonePhoto { id: string; at: string; tz?: string; /** Camera model: photos with no zone join a trip shot on the same camera. */ cam?: string }

/** A photo with no zone joins a trip from the same camera when it's within this many days of the trip's last photo. */
export const LOOSE_GAP_DAYS = 5;

export function fmtOffset(minutesEast: number): string {
  const s = minutesEast < 0 ? "-" : "+", a = Math.abs(minutesEast);
  return `${s}${String(Math.floor(a / 60)).padStart(2, "0")}:${String(a % 60).padStart(2, "0")}`;
}

/** This device's home offsets: winter and summer time, from its own clock. */
export function homeOffsets(now = new Date()): string[] {
  const y = now.getFullYear();
  return [...new Set([new Date(y, 0, 1), new Date(y, 6, 1)].map((d) => fmtOffset(-d.getTimezoneOffset())))];
}

const normTz = (tz?: string) => { const m = tz ? /^([+-])(\d{2}):?(\d{2})$/.exec(tz) : null; return m ? `${m[1]}${m[2]}:${m[3]}` : null; };

/** A likely place for a time zone, only as a hint ("Japan or Korea?"). */
export const ZONE_HINT: Record<string, string> = {
  "+09:00": "Japan or Korea", "+08:00": "China, Taiwan or Singapore", "+07:00": "Thailand or Vietnam", "+05:30": "India",
  "+04:00": "the UAE", "+03:00": "Turkey, Saudi Arabia or East Africa", "+02:00": "Eastern Europe or South Africa",
  "+01:00": "Central Europe or West Africa", "+00:00": "the UK, Ireland or Portugal", "+10:00": "Eastern Australia",
  "+12:00": "New Zealand", "-03:00": "Brazil or Argentina", "-04:00": "the US East Coast (summer) or the Caribbean",
  "-05:00": "the US East or Central (summer)", "-06:00": "the US Central or Mexico", "-07:00": "the US Mountain or West (summer)",
  "-08:00": "the US West Coast", "-10:00": "Hawaii",
};

export const zoneLabel = (z: string) => `UTC${z.replace(/:00$/, "").replace(/^([+-])0/, "$1")}`;

export const ZONE_GAP_DAYS = 10;

export function buildZoneTrips(photos: ZonePhoto[], home: string[]): Trip[] {
  const homeSet = new Set(home.map((h) => normTz(h)).filter(Boolean) as string[]);
  const ps = photos
    .map((p) => ({ ...p, z: normTz(p.tz) }))
    .filter((p): p is typeof p & { z: string } => !!p.z && !homeSet.has(p.z) && Number.isFinite(epoch(p)))
    .map((p) => ({ ...p, t: epoch(p) }))
    .sort((a, b) => a.t - b.t || a.id.localeCompare(b.id));
  const segs: (typeof ps)[] = [];
  for (const p of ps) {
    const cur = segs[segs.length - 1];
    // Still in the same away zone within ZONE_GAP_DAYS: the same trip (days without photos don't end it)
    if (cur && cur[cur.length - 1].z === p.z && p.t - cur[cur.length - 1].t <= ZONE_GAP_DAYS * 86400000) cur.push(p); else segs.push([p]);
  }
  // Photos with neither a zone nor a place: the same camera, just after a trip's photos, belongs to that trip
  const loose = photos.filter((p) => !normTz(p.tz) && p.cam && /^\d{4}-\d{2}-\d{2}T/.test(p.at));
  const used = new Set<string>();
  for (const seg of segs) {
    const cams = new Set(seg.map((p) => p.cam).filter(Boolean));
    if (!cams.size) continue;
    const z = seg[0].z;
    const cand = loose.filter((p) => !used.has(p.id) && cams.has(p.cam)).map((p) => ({ ...p, z, t: epoch({ at: p.at, tz: z }) })).sort((a, b) => a.t - b.t);
    for (const p of cand) {
      const first = seg[0].t, last = seg[seg.length - 1].t;
      if (p.t >= first - 86400000 && p.t <= last + LOOSE_GAP_DAYS * 86400000) { seg.push(p); seg.sort((a, b) => a.t - b.t); used.add(p.id); }
    }
  }

  return segs.filter((s) => s.length >= MIN_PHOTOS).map((seg) => {
    const days: TripDay[] = [];
    for (const p of seg) {
      const day = p.at.slice(0, 10);
      let d = days.find((x) => x.day === day);
      if (!d) { d = { day, ids: [], places: [] }; days.push(d); }
      d.ids.push(p.id);
    }
    const z = seg[0].z;
    return {
      id: `z-${seg[0].id}`, title: `A trip · ${zoneLabel(z)}`, sub: ZONE_HINT[z] ? `${ZONE_HINT[z]}?` : "",
      start: seg[0].at.slice(0, 10), end: seg[seg.length - 1].at.slice(0, 10),
      days, places: [], ids: seg.map((p) => p.id), zone: z,
    };
  }).reverse();
}

/** A trip with a place the person named: one stop per day at that city, so the map and cards work. */
export function placeTrip(t: Trip, c: { n: string; c: string; lat: number; lng: number }, pins: Record<string, { lat: number; lng: number }> = {}): Trip {
  const places: Place[] = t.days.map((d) => {
    const pin = pins[d.day];
    return { lat: pin?.lat ?? c.lat, lng: pin?.lng ?? c.lng, start: `${d.day}T00:00:00`, end: `${d.day}T23:59:59`, day: d.day, ids: d.ids, name: pin ? `${c.n} · pinned` : c.n, country: c.c };
  });
  return { ...t, title: c.n, sub: c.c, places, days: t.days.map((d, i) => ({ ...d, places: [i] })) };
}
