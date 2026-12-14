import { useEffect, useMemo } from "react";
import { Link, useLocation } from "wouter";
import { ChevronRight, Map as MapIcon, MapPin } from "lucide-react";
import { fmtRange, useTrips } from "@/lib/trips/useTrips";
import { AtlasMap } from "./AtlasMap";

/** Library → Trips: every trip Kinora found in this device's photos. */
export function TripsList() {
  const { trips, items, scanned, total, located } = useTrips();
  const [, navigate] = useLocation();
  // One pin per trip, named by its country, on the illustrated map
  const pins = useMemo(() => (trips ?? []).filter((t) => t.places.length).map((t) => {
    const n = t.places.length, cs = new Map<string, number>();
    for (const p of t.places) if (p.country) cs.set(p.country, (cs.get(p.country) ?? 0) + 1);
    const country = [...cs.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
    return { id: t.id, lat: t.places.reduce((s, p) => s + p.lat, 0) / n, lng: t.places.reduce((s, p) => s + p.lng, 0) / n, label: country || t.title, aria: `Open ${t.title}` };
  }), [trips]);
  const covers = useMemo(() => (trips ?? []).map((t) => {
    const it = items.get(t.ids[Math.floor(t.ids.length / 2)]) ?? items.get(t.ids[0]);
    return it ? URL.createObjectURL(it.blob) : "";
  }), [trips, items]);
  useEffect(() => () => covers.forEach((u) => u && URL.revokeObjectURL(u)), [covers]);

  const reading = total > 0 && scanned < total;
  return (
    <div className="trl" data-testid="library-trips">
      {reading && (
        <p className="trl-scan dk-glass" role="status">
          <span className="trl-lcd"><i>READ</i><b>{String(scanned).padStart(2, "0")}</b><i>/{total}</i></span>
          Reading dates and places on this device
        </p>
      )}
      {pins.length > 0 && (
        <div className="trl-atlas" data-testid="library-trips-map">
          <AtlasMap points={pins} active={-1} route={false} label="Map of your trips" fitLabel="Fit all" maxFitK={2500}
            pad={{ top: 40, bottom: 60, left: 60, right: 70 }} animate={false} onPin={(i) => navigate(`/trip/${encodeURIComponent(pins[i].id)}`)} />
        </div>
      )}
      <Link href="/map" className="trl-map dk-glass" data-testid="library-photo-map">
        <span className="trl-map-ic"><MapIcon aria-hidden /></span>
        <span><b>Photo map</b><small>{located ? `${located} ${located === 1 ? "photo" : "photos"} with a place, as pins on the map` : "Every photo with a place, as pins on the map"}</small></span>
        <ChevronRight aria-hidden />
      </Link>
      {trips === null ? (
        <div className="trl-list" aria-busy="true">{[0, 1].map((k) => <span key={k} className="trl-card trl-ph dk-glass" />)}</div>
      ) : trips.length === 0 ? (
        <div className="dk-empty dk-glass">
          <p className="dk-serif" style={{ fontSize: 21, lineHeight: 1.1 }}>No trips yet</p>
          <p className="dk-fine">
            Kinora makes a trip from photos that carry a date and a location: away from home, and no more than a day and a half apart.
            {located ? ` ${located} of your photos have a location so far.` : " None of your photos have a location yet."}
          </p>
          <p className="dk-fine">On iPhone, Safari's photo picker often removes location. Pick from Files, or use the iPhone app when it arrives: it reads location directly. Places are read on this device and never uploaded.</p>
          <Link href="/lab" className="dk-btn-amber">Import photos</Link>
        </div>
      ) : (
        <div className="trl-list">
          {trips.map((t, k) => (
            <Link key={t.id} href={`/trip/${encodeURIComponent(t.id)}`} className="trl-card dk-glass" data-testid="library-trip">
              {covers[k] && <img src={covers[k]} alt="" loading="lazy" decoding="async" />}
              <span className="trl-t">
                <span className="dk-eyebrow-c">{fmtRange(t.start, t.end)}</span>
                <b className="dk-serif">{t.title}</b>
                <small><MapPin aria-hidden /> {t.zone && !t.places.length ? `No location · ${t.zone.startsWith("+") || t.zone.startsWith("-") ? `UTC${t.zone.replace(/:00$/, "").replace(/^([+-])0/, "$1")}` : ""}` : `${t.places.length} ${t.places.length === 1 ? "place" : "places"}`} · {t.days.length} {t.days.length === 1 ? "day" : "days"} · {t.ids.length} frames{t.sub ? ` · ${t.sub}` : ""}</small>
              </span>
            </Link>
          ))}
        </div>
      )}
      <p className="dk-fine trl-c">Built from each photo's date, time and location, read on this device. Photos with no location are grouped by the time zone their camera was set to.</p>
    </div>
  );
}
