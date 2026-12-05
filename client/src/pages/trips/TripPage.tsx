import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation } from "wouter";
import { ArrowLeft, Check, Clapperboard, X } from "lucide-react";
import { gallery } from "@/lib/lab/gallery";
import { decodeTo } from "@/lib/lab/pairs";
import { DEFAULT_PARAMS, LOOKS, pickLook, sectionOf } from "@/lib/lab/pipeline";
import { builtinParams, useLookPrefs } from "@/lib/lab/looklib";
import { haptic } from "@/lib/motion";
import { fmtRange, invalidateTrips, useTrips } from "@/lib/trips/useTrips";
import { zoneLabel, type Trip } from "@/lib/trips/build";
import { nameTripPlace, pinTripDay, searchCities, tripPins } from "@/lib/trips/names";
import { Crosshair } from "lucide-react";
import type { City } from "@/lib/trips/cities";
import { TripMap, type TripMapHandle } from "@/components/trips/TripMap";
import { lookCode, lookTitle } from "@/pages/lab/develop/film";
import { useLookThumbs, type SourcePixels } from "@/pages/lab/develop/thumbs";
import { codeFor } from "@/pages/user/LibraryHub";

/**
 * Trip (/trip/:id), an L3 page (docs/design/prototype: Trip). A map with
 * numbered places and the route, a day dial, and a card per place that
 * follows the map. "Develop trip" (L4) puts one look on every frame.
 */

const dayLabel = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" });
const hm = (at: string) => at.slice(11, 16);

export default function TripPage({ tripId }: { tripId: string }) {
  const [, navigate] = useLocation();
  const { trips, items } = useTrips();
  const trip = trips?.find((t) => t.id === tripId);
  const [day, setDay] = useState<string | null>(null);
  const [active, setActive] = useState(-1);
  const [dev, setDev] = useState(false);
  // Pinning the exact spot for one day (trips found from time zones)
  const [picking, setPicking] = useState<string | null>(null);
  const map = useRef<TripMapHandle>(null);
  const cards = useRef<(HTMLElement | null)[]>([]);

  useEffect(() => { if (trip) document.title = `${trip.title} · Kinora`; }, [trip]);

  const shown = useMemo(() => (trip ? trip.places.map((p, i) => ({ p, i })).filter(({ p }) => !day || p.day === day) : []), [trip, day]);
  const points = useMemo(() => shown.map(({ p, i }) => ({ lat: p.lat, lng: p.lng, label: String(i + 1), aria: `Place ${i + 1}: ${p.name}, ${hm(p.start)}` })), [shown]);

  // thumbnails for the place cards: up to six per place
  const urls = useMemo(() => {
    const m = new Map<string, string>();
    for (const { p } of shown) for (const id of p.ids.slice(0, 6)) { const it = items.get(id); if (it && !m.has(id)) m.set(id, URL.createObjectURL(it.blob)); }
    return m;
  }, [shown, items]);
  useEffect(() => () => urls.forEach((u) => URL.revokeObjectURL(u)), [urls]);

  const back = () => (history.length > 1 ? history.back() : navigate("/library?s=trips"));

  if (!trips) return <div className="tp" aria-busy="true"><div className="tp-scroll"><p className="dk-fine">Reading your trip on this device…</p></div></div>;
  if (!trip) {
    return (
      <div className="tp"><div className="tp-scroll">
        <header className="lk-hrow"><button type="button" className="dk-ibtn dk-glass" onClick={back} aria-label="Back"><ArrowLeft aria-hidden /></button><span /><span /></header>
        <div className="dk-empty dk-glass"><p className="dk-serif" style={{ fontSize: 21 }}>Trip not found</p><p className="dk-fine">Its photos may have been deleted from this device.</p><Link href="/library?s=trips" className="dk-btn-amber">All trips</Link></div>
      </div></div>
    );
  }

  const pick = (k: number) => {
    setActive(k);
    map.current?.focus(k);
    cards.current[k]?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  };
  const frames = day ? trip.days.find((d) => d.day === day)?.ids.length ?? 0 : trip.ids.length;

  return (
    <div className="tp" data-testid="trip-page">
      <div className="tp-scroll">
        <header className="lk-hrow">
          <button type="button" className="dk-ibtn dk-glass" onClick={back} aria-label="Back" data-testid="trip-back"><ArrowLeft aria-hidden /></button>
          <span className="dk-eyebrow-c">Trip</span>
          <span />
        </header>
        <div className="tp-head">
          <span className="tp-lcd" aria-label={`${trip.days.length} days, ${trip.places.length} places, ${trip.ids.length} frames`}>
            <i>DAYS</i><b>{String(trip.days.length).padStart(2, "0")}</b><i>·</i><i>PLACES</i><b>{String(trip.places.length).padStart(2, "0")}</b><i>·</i><i>FR</i><b>{trip.ids.length}</b>
          </span>
          <h1 className="dk-serif tp-h">{trip.title}</h1>
          <p className="tp-sub">{fmtRange(trip.start, trip.end)}{trip.sub ? ` · ${trip.sub}` : ""}</p>
        </div>

        {trip.zone && <WherePrompt trip={trip} />}

        {trip.places.length === 0 ? (
          <div className="tp-grid" data-testid="trip-photos">
            {trip.ids.map((id) => { const it = items.get(id); return it && <TripThumb key={id} id={id} blob={it.blob} />; })}
          </div>
        ) : <>
        <div className="tp-map">
          <TripMap ref={map} points={points} active={shown.findIndex(({ i }) => i === active)} label={`Map of ${trip.title}`}
            onPin={(k) => pick(shown[k].i)}
            onPick={picking ? (ll) => { pinTripDay(trip.id, picking, ll); setPicking(null); } : undefined} />
        </div>

        <div className="tp-days" role="radiogroup" aria-label="Day">
          <button type="button" role="radio" aria-checked={!day} className="tp-day dk-glass" onClick={() => { setDay(null); setActive(-1); haptic("select"); }}>All days</button>
          {trip.days.map((d, k) => (
            <button key={d.day} type="button" role="radio" aria-checked={day === d.day} className="tp-day dk-glass" onClick={() => { setDay(d.day); setActive(-1); haptic("select"); }}>
              <b>Day {k + 1}</b> {dayLabel(d.day)}
            </button>
          ))}
        </div>

        <ol className="tp-places">
          {shown.map(({ p, i }) => {
            const looks = [...new Set(p.ids.map((id) => { const it = items.get(id); return it ? codeFor(it) : null; }).filter(Boolean))];
            const cam = items.get(p.ids[0])?.info?.model;
            return (
              <li key={i} ref={(el) => { cards.current[i] = el; }} className={`tp-place dk-glass${i === active ? " is-on" : ""}`}>
                <button type="button" className="tp-place-h" onClick={() => pick(i)} aria-pressed={i === active}>
                  <span className="tp-num">{i + 1}</span>
                  <span className="min-w-0"><b>{p.name}</b><small>{dayLabel(p.day)} · {hm(p.start)}{p.end !== p.start ? `–${hm(p.end)}` : ""} · {p.ids.length} {p.ids.length === 1 ? "frame" : "frames"}{cam ? ` · ${cam}` : ""}</small></span>
                  {looks.length > 0 && <span className="dk-code tp-look">{looks[0]}{looks.length > 1 ? ` +${looks.length - 1}` : ""}</span>}
                </button>
                {trip.zone && (
                  <div className="tp-pinrow">
                    <button type="button" className={`tp-pinbtn${picking === p.day ? " is-on" : ""}`} data-testid="trip-pin-spot"
                      onClick={() => { setPicking(picking === p.day ? null : p.day); haptic("select"); document.querySelector(".tp-map")?.scrollIntoView({ behavior: "smooth", block: "center" }); }}>
                      <Crosshair aria-hidden /> {picking === p.day ? "Tap the map… (cancel)" : tripPins()[trip.id]?.[p.day] ? "Move the exact spot" : "Pin the exact spot"}
                    </button>
                    {tripPins()[trip.id]?.[p.day] && picking !== p.day && <button type="button" className="tp-pinbtn" onClick={() => pinTripDay(trip.id, p.day, null)}>Remove pin</button>}
                  </div>
                )}
                <div className="tp-strip">
                  {p.ids.slice(0, 6).map((id) => urls.get(id) && (
                    <Link key={id} href={`/lab?photo=${encodeURIComponent(id)}`} aria-label="Open in Develop"><img src={urls.get(id)} alt="" loading="lazy" decoding="async" /></Link>
                  ))}
                  {p.ids.length > 6 && <span className="tp-more">+{p.ids.length - 6}</span>}
                </div>
              </li>
            );
          })}
        </ol>
        </>}
        <p className="dk-fine tp-c">{trip.zone ? "Found from the time zone in your photos (they have no location); pin the exact spots yourself. " : ""}Places come from each photo's location, read on this device; your photos are never uploaded. Map: OpenStreetMap contributors via OpenFreeMap (it sees the area shown, not your photos).</p>
      </div>

      <div className="lk-dock dk-glass-hi">
        <span className="tp-dock-t"><b>{day ? `Day ${trip.days.findIndex((d) => d.day === day) + 1}` : "Whole trip"}</b><small>{frames} frames</small></span>
        <button type="button" className="lk-use" onClick={() => { setDev(true); haptic("select"); }} data-testid="trip-develop"><Clapperboard aria-hidden /><span>Develop {day ? "this day" : "trip"}</span></button>
      </div>

      {dev && <DevelopTrip trip={trip} day={day} items={items} onClose={() => setDev(false)} />}
    </div>
  );
}

/* ---------- Develop trip (L4): one look on every frame ---------- */
function DevelopTrip({ trip, day, items, onClose }: { trip: Trip; day: string | null; items: Map<string, import("@/lib/lab/gallery").GalleryItem>; onClose: () => void }) {
  const ids = day ? trip.days.find((d) => d.day === day)?.ids ?? [] : trip.ids;
  const cover = items.get(ids[Math.floor(ids.length / 2)]) ?? items.get(ids[0]);
  const [px, setPx] = useState<SourcePixels | null>(null);
  useEffect(() => { let alive = true; if (cover) decodeTo(cover.blob, { edge: 320 }).then((p) => alive && setPx(p)).catch(() => undefined); return () => { alive = false; }; }, [cover]);
  const favs = useLookPrefs().favs.filter((k) => k.startsWith("k:")).map((k) => k.slice(2));
  const offer = useMemo(() => {
    const base = LOOKS.filter((l) => ["Signature", "Cinema", "Photo", "Black & White", "Slide & Instant"].includes(sectionOf(l)));
    const fav = favs.map((id) => LOOKS.find((l) => l.id === id)).filter(Boolean) as typeof LOOKS;
    return [...new Map([...fav, ...base].map((l) => [l.id, l])).values()].slice(0, 15);
  }, [favs.join()]); // eslint-disable-line react-hooks/exhaustive-deps
  const jobs = useMemo(() => offer.map((l) => ({ key: l.id, params: builtinParams(l.id, l.texture ? { grain: l.texture.grain, halation: l.texture.halation } : {}), custom: null })), [offer]);
  const thumbs = useLookThumbs(px, jobs);
  const [sel, setSel] = useState<string>(offer[0]?.id ?? "");
  const [done, setDone] = useState(-1);

  useEffect(() => { document.body.dataset.focusTool = "1"; return () => { delete document.body.dataset.focusTool; }; }, []);
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === "Escape" && done < 0) onClose(); }; window.addEventListener("keydown", k); return () => window.removeEventListener("keydown", k); }, [done, onClose]);

  const run = async () => {
    if (!sel) return;
    haptic("impact"); setDone(0);
    let k = 0;
    for (const id of ids) {
      const it = items.get(id);
      if (it) {
        const p = { ...DEFAULT_PARAMS, ...it.params };
        await gallery.saveEdits(id, { ...p, ...pickLook(p, sel) }, null);
        it.params = { ...p, ...pickLook(p, sel) }; it.custom = null;
      }
      k++; setDone(k);
    }
    invalidateTrips(); haptic("success");
  };
  const l = LOOKS.find((x) => x.id === sel);
  const finished = done >= ids.length && ids.length > 0;

  return (
    <div className="td" role="dialog" aria-modal="true" aria-labelledby="td-h" data-testid="trip-develop-sheet">
      <header className="td-h">
        <button type="button" className="dk-ibtn dk-glass" onClick={onClose} aria-label="Close" disabled={done >= 0 && !finished}><X aria-hidden /></button>
        <span className="dk-eyebrow-c">Develop {day ? "day" : "trip"}</span>
        <span />
      </header>
      <h2 id="td-h" className="dk-serif td-title">One look for {day ? "the day" : "the whole trip"}</h2>
      <div className="td-prev">
        {sel && thumbs[sel] ? <img src={thumbs[sel]} alt={`${trip.title} in ${l?.name ?? "the look"}`} /> : <span className="td-ph" />}
        {l && <span className="dk-code td-code">{lookCode(l.name)}</span>}
      </div>
      <div className="td-looks" role="radiogroup" aria-label="Look">
        {offer.map((o) => (
          <button key={o.id} type="button" role="radio" aria-checked={sel === o.id} className="td-look" onClick={() => { setSel(o.id); haptic("tick"); }} disabled={done >= 0}>
            {thumbs[o.id] ? <img src={thumbs[o.id]} alt="" /> : <i />}
            <b>{lookCode(o.name)}</b><small>{lookTitle(o.name)}</small>
          </button>
        ))}
      </div>
      {done >= 0 && (
        <p className="td-prog" role="status">
          <span className="trl-lcd"><i>DEV</i><b>{String(done).padStart(2, "0")}</b><i>/{ids.length}</i></span>
          {finished ? "Developed. Every frame keeps its original; undo any one in Develop." : "Developing every frame on this device…"}
        </p>
      )}
      <div className="td-act">
        {finished
          ? <button type="button" className="lk-use" onClick={onClose}><Check aria-hidden /><span>Done</span></button>
          : <button type="button" className="lk-use" onClick={run} disabled={done >= 0 || !sel} data-testid="trip-develop-run"><span>Develop {ids.length} frames</span></button>}
      </div>
    </div>
  );
}

/* ---------- Trips from time zones: say where it was ---------- */
function WherePrompt({ trip }: { trip: Trip }) {
  const named = trip.places.length > 0;
  const [open, setOpen] = useState(!named);
  const [q, setQ] = useState("");
  const [cities, setCities] = useState<City[] | null>(null);
  useEffect(() => { if (open && !cities) import("@/lib/trips/cities").then((m) => setCities(m.CITIES)); }, [open, cities]);
  const hits = cities ? searchCities(cities, q) : [];
  if (!open) {
    return (
      <p className="dk-fine tp-where-done">
        Placed by you in {trip.title}. <button type="button" className="underline" onClick={() => setOpen(true)}>Change</button>
      </p>
    );
  }
  return (
    <div className="tp-where dk-glass" data-testid="trip-where">
      <b>Where was this?</b>
      <p className="dk-fine">These photos have no location, but their clocks were set to {zoneLabel(trip.zone!)}{trip.sub ? `, likely ${trip.sub.replace(/\?$/, "")}` : ""}. Name the place to put the trip on the map.</p>
      <input className="tp-where-in" value={q} onChange={(e) => setQ(e.target.value)} placeholder="City, e.g. Tokyo" aria-label="City" autoComplete="off" data-testid="trip-where-input" />
      {hits.length > 0 && (
        <ul className="tp-where-list">
          {hits.map((c) => (
            <li key={`${c.n}|${c.c}`}>
              <button type="button" onClick={() => { nameTripPlace(trip.id, c); setOpen(false); setQ(""); haptic("success"); }}>
                <b>{c.n}</b> <small>{c.c}</small>
              </button>
            </li>
          ))}
        </ul>
      )}
      {named && <button type="button" className="dk-fine underline" onClick={() => { nameTripPlace(trip.id, null); }}>Remove the place</button>}
    </div>
  );
}

function TripThumb({ id, blob }: { id: string; blob: Blob }) {
  const url = useMemo(() => URL.createObjectURL(blob), [blob]);
  useEffect(() => () => URL.revokeObjectURL(url), [url]);
  return <Link href={`/lab?photo=${encodeURIComponent(id)}`} aria-label="Open in Develop"><img src={url} alt="" loading="lazy" decoding="async" /></Link>;
}
