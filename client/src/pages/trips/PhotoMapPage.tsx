import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation } from "wouter";
import { ArrowLeft, X } from "lucide-react";
import { useTrips } from "@/lib/trips/useTrips";
import { nearestCity } from "@/lib/trips/build";
import type { City } from "@/lib/trips/cities";
import type { GalleryItem } from "@/lib/lab/gallery";
import { TripMap, type TripMapHandle } from "@/components/trips/TripMap";
import { AtlasMap } from "@/components/trips/AtlasMap";
import { codeFor } from "@/pages/user/LibraryHub";
import { haptic } from "@/lib/motion";

/**
 * Photo map (/map): every photo that carries a location, as a small print on
 * the map. Photos taken within ~150 m of each other share a pin with a count.
 * Tap a pin for its photos. Locations are read on this device and never
 * uploaded; the map service only sees the area shown.
 */

/** Keep pins clear of the title above and the place chips below. */
const PAD = { top: 100, bottom: 120, left: 40, right: 56 };

interface Spot { key: string; lat: number; lng: number; ids: string[]; first: string; last: string }

/** Group located photos into spots of about 150 m. */
function spotsOf(items: GalleryItem[]): Spot[] {
  const m = new Map<string, Spot>();
  for (const it of items) {
    const { lat, lng, at } = it.info ?? {};
    if (typeof lat !== "number" || typeof lng !== "number") continue;
    const key = `${Math.round(lat * 700)}|${Math.round(lng * 700)}`;
    const s = m.get(key) ?? m.set(key, { key, lat: 0, lng: 0, ids: [], first: at ?? "", last: at ?? "" }).get(key)!;
    s.lat += lat; s.lng += lng; s.ids.push(it.id);
    if (at && (!s.first || at < s.first)) s.first = at;
    if (at && at > s.last) s.last = at;
  }
  return [...m.values()].map((s) => ({ ...s, lat: s.lat / s.ids.length, lng: s.lng / s.ids.length })).sort((a, b) => a.first.localeCompare(b.first));
}

/** A small square thumbnail, so dozens of pins stay light. */
async function thumb(blob: Blob, edge = 120): Promise<string> {
  const bmp = await createImageBitmap(blob, { imageOrientation: "from-image" } as ImageBitmapOptions);
  const s = Math.min(bmp.width, bmp.height), c = document.createElement("canvas"); c.width = c.height = edge;
  c.getContext("2d")!.drawImage(bmp, (bmp.width - s) / 2, (bmp.height - s) / 2, s, s, 0, 0, edge, edge);
  bmp.close?.();
  const b = await new Promise<Blob | null>((r) => c.toBlob(r, "image/jpeg", 0.8));
  return b ? URL.createObjectURL(b) : "";
}

const when = (a: string, b: string) => {
  const d = (s: string) => new Date(`${s.slice(0, 10)}T12:00:00`).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
  return !a ? "" : a.slice(0, 10) === b.slice(0, 10) ? d(a) : `${d(a)} – ${d(b)}`;
};

export default function PhotoMapPage() {
  const [, navigate] = useLocation();
  const { trips, items, scanned, total } = useTrips();
  const spots = useMemo(() => spotsOf([...items.values()]), [items]);
  const [thumbs, setThumbs] = useState<Record<string, string>>({});
  const [active, setActive] = useState(-1);
  const [cities, setCities] = useState<City[] | null>(null);
  const map = useRef<TripMapHandle>(null);
  // The illustrated map fits every continent on a phone; the street map is for one place at a time
  const [streets, setStreets] = useState(false);

  useEffect(() => { document.title = "Photo map · Kinora"; import("@/lib/trips/cities").then((m) => setCities(m.CITIES)); }, []);
  useEffect(() => {
    let alive = true; const made: string[] = [];
    (async () => {
      for (const s of spots) {
        const it = items.get(s.ids[0]); if (!it || thumbs[s.key]) continue;
        try { const u = await thumb(it.blob); made.push(u); if (alive) setThumbs((t) => ({ ...t, [s.key]: u })); } catch { /* unreadable */ }
      }
    })();
    return () => { alive = false; };
  }, [spots]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => Object.values(thumbs).forEach((u) => u && URL.revokeObjectURL(u)), []); // eslint-disable-line react-hooks/exhaustive-deps

  const points = useMemo(() => spots.map((s) => ({
    lat: s.lat, lng: s.lng, label: String(s.ids.length), thumb: thumbs[s.key] || undefined,
    aria: `${s.ids.length} ${s.ids.length === 1 ? "photo" : "photos"}${cities ? ` near ${nearestCity(s, cities)?.n ?? "here"}` : ""}`,
  })), [spots, thumbs, cities]);

  // Places: spots grouped by the city they are near, most photos first. A phone can't show
  // pins on several continents at once, so the map opens on the biggest place when they are far apart.
  const groups = useMemo(() => {
    if (!cities) return [];
    const m = new Map<string, { name: string; idx: number[]; n: number }>();
    spots.forEach((s, i) => {
      const c = nearestCity(s, cities), near = c ? null : nearestCity(s, cities, 250);
      const name = c?.n ?? (near ? `Near ${near.n}` : "Elsewhere");
      const g = m.get(name) ?? m.set(name, { name, idx: [], n: 0 }).get(name)!;
      g.idx.push(i); g.n += s.ids.length;
    });
    return [...m.values()].sort((a, b) => b.n - a.n);
  }, [spots, cities]);
  const wide = spots.length > 1 && Math.max(...spots.map((s) => s.lng)) - Math.min(...spots.map((s) => s.lng)) > 100;
  const [group, setGroup] = useState<string | null>(null);
  const cur = group === "all" ? null : groups.find((g) => g.name === group) ?? (streets && wide && group === null ? groups[0] : null);
  const fitIdx = cur?.idx ?? null;

  const sel = spots[active];
  const selUrls = useMemo(() => (sel ? sel.ids.slice(0, 12).map((id) => { const it = items.get(id); return it ? { id, url: URL.createObjectURL(it.blob), code: codeFor(it) } : null; }).filter(Boolean) as { id: string; url: string; code: string | null }[] : []), [sel, items]);
  useEffect(() => () => selUrls.forEach((u) => URL.revokeObjectURL(u.url)), [selUrls]);
  const place = sel && cities ? nearestCity(sel, cities) : null;
  const located = spots.reduce((n, s) => n + s.ids.length, 0);
  const reading = total > 0 && scanned < total;

  return (
    <div className="pm" data-testid="photo-map">
      <div className="pm-map">
        {streets ? (
          <TripMap ref={map} points={points} active={active} route={false} fitIdx={fitIdx} pad={PAD} fitLabel={cur ? `Fit ${cur.name}` : "Fit all"} label="Street map of your photos"
            onPin={(i) => { setActive(i); map.current?.focus(i); }} />
        ) : (
          <AtlasMap ref={map} points={points} active={active} route={false} fitIdx={fitIdx} pad={PAD} fitLabel={cur ? `Fit ${cur.name}` : "Fit all"} label="Map of your photos"
            animate={false} locator locatorTop={74} onPin={(i) => { setActive(i); map.current?.focus(i); }} />
        )}
      </div>
      <div className="pm-top">
        <button type="button" className="dk-ibtn dk-glass" aria-label="Back" onClick={() => (history.length > 1 ? history.back() : navigate("/library?s=trips"))}><ArrowLeft aria-hidden /></button>
        <span className="pm-title dk-glass">
          <b>Photo map</b>
          <small>{reading ? `Reading places · ${scanned}/${total}` : `${located} ${located === 1 ? "photo" : "photos"} · ${spots.length} ${spots.length === 1 ? "spot" : "spots"}${trips?.length ? ` · ${trips.length} ${trips.length === 1 ? "trip" : "trips"}` : ""}`}</small>
        </span>
        <span className="pm-mode tp-mapmode" role="radiogroup" aria-label="Map style" data-testid="photo-map-mode">
          <button type="button" role="radio" aria-checked={!streets} onClick={() => { setStreets(false); haptic("select"); }}>Map</button>
          <button type="button" role="radio" aria-checked={streets} onClick={() => { setStreets(true); haptic("select"); }}>Streets</button>
        </span>
      </div>

      {!reading && trips !== null && spots.length === 0 && (
        <div className="pm-empty dk-empty dk-glass">
          <p className="dk-serif" style={{ fontSize: 21 }}>No places yet</p>
          <p className="dk-fine">Photos show up here when they carry a location. On iPhone, Safari's photo picker often removes it: pick from Files instead. Places are read on this device and never uploaded.</p>
          <Link href="/lab" className="dk-btn-amber">Import photos</Link>
        </div>
      )}

      {!sel && groups.length > 1 && (
        <div className="pm-places" role="radiogroup" aria-label="Places" data-testid="photo-map-places">
          <button type="button" role="radio" aria-checked={!cur} className={`pm-place dk-glass${!cur ? " is-on" : ""}`} onClick={() => { setGroup("all"); haptic("select"); }}>
            <b>All</b><small>{located}</small>
          </button>
          {groups.map((g) => (
            <button key={g.name} type="button" role="radio" aria-checked={cur?.name === g.name} className={`pm-place dk-glass${cur?.name === g.name ? " is-on" : ""}`}
              onClick={() => { setGroup(g.name); setActive(-1); haptic("select"); }}>
              <b>{g.name}</b><small>{g.n}</small>
            </button>
          ))}
        </div>
      )}

      {sel && (
        <section className="pm-sheet dk-glass-hi" aria-label="Photos here" data-testid="photo-map-spot">
          <div className="pm-sheet-h">
            <b>{place ? place.n : "Here"}</b>
            <small>{sel.ids.length} {sel.ids.length === 1 ? "frame" : "frames"} · {when(sel.first, sel.last)}</small>
            <button type="button" className="dk-ibtn" style={{ width: 30, height: 30, minHeight: 0 }} aria-label="Close" onClick={() => { setActive(-1); haptic("tick"); }}><X aria-hidden /></button>
          </div>
          <div className="pm-strip">
            {selUrls.map((u) => (
              <Link key={u.id} href={`/lab?photo=${encodeURIComponent(u.id)}`} aria-label="Open in Develop">
                <img src={u.url} alt="" loading="lazy" decoding="async" />
                {u.code && <span className="dk-code">{u.code}</span>}
              </Link>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
