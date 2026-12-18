import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation } from "wouter";
import { ArrowLeft, Check, Clapperboard, Film, Share2, X } from "lucide-react";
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
import { AtlasMap } from "@/components/trips/AtlasMap";
import { CITIES } from "@/lib/trips/cities";
import { lookCode, lookTitle } from "@/pages/lab/develop/film";
import { useLookThumbs, type SourcePixels } from "@/pages/lab/develop/thumbs";
import { codeFor } from "@/pages/user/LibraryHub";
import { dayPlace, drawTripCard, fmtKm, renderTrip, tripFilm, tripKm, type TripFrame } from "@/lib/trips/tripfilm";
import { canvasPng } from "@/lib/lab/rollreveal";
import { deliverFiles } from "@/lib/lab/batch";

/**
 * Trip (/trip/:id), an L3 page (docs/design/prototype: Trip). A map with
 * numbered places and the route, a day strip, the numbers (days, places,
 * frames, km), and a card per place that follows the map. "Develop whole
 * trip" (L4) puts one look on every frame; the trip film and route card are
 * made on this device to share.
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
  // The illustrated map shows the country (Japan, the Baltic); the street map shows exact spots and is where a spot is pinned
  const [streets, setStreets] = useState(false);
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

  // place names for the illustrated map: known cities around the trip
  const labels = useMemo(() => {
    if (!trip?.places.length) return [];
    const la = trip.places.map((p) => p.lat), lo = trip.places.map((p) => p.lng);
    const [a, b, c, d] = [Math.min(...la) - 3, Math.max(...la) + 3, Math.min(...lo) - 4, Math.max(...lo) + 4];
    return CITIES.filter((ct) => ct.lat > a && ct.lat < b && ct.lng > c && ct.lng < d);
  }, [trip]);

  const country = useMemo(() => {
    const cs = new Map<string, number>();
    for (const p of trip?.places ?? []) if (p.country) cs.set(p.country, (cs.get(p.country) ?? 0) + 1);
    return cs.size === 1 ? [...cs.keys()][0] : "";
  }, [trip]);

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

  const dist = tripKm(trip);
  const dayNo = day ? trip.days.findIndex((d) => d.day === day) + 1 : 0;

  return (
    <div className="tp" data-testid="trip-page">
      <div className="tp-scroll">
        <header className="lk-hrow">
          <button type="button" className="dk-ibtn dk-glass" onClick={back} aria-label="Back" data-testid="trip-back"><ArrowLeft aria-hidden /></button>
          <span className="dk-eyebrow-c">Trip</span>
          <span />
        </header>

        {trip.zone && <WherePrompt trip={trip} />}

        {trip.places.length > 0 && <>
        <div className="tp-map" data-mode={streets || picking ? "streets" : "atlas"}>
          {streets || picking ? (
            <TripMap ref={map} points={points} active={shown.findIndex(({ i }) => i === active)} label={`Street map of ${trip.title}`}
              onPin={(k) => pick(shown[k].i)}
              onPick={picking ? (ll) => { pinTripDay(trip.id, picking, ll); setPicking(null); } : undefined} />
          ) : (
            <AtlasMap ref={map} points={points} active={shown.findIndex(({ i }) => i === active)} label={`Map of ${trip.title}`}
              cityLabels={labels} locator={country || true} onPin={(k) => pick(shown[k].i)} />
          )}
          {!picking && (
            <div className="tp-mapmode" role="radiogroup" aria-label="Map style" data-testid="trip-mapmode">
              <button type="button" role="radio" aria-checked={!streets} onClick={() => { setStreets(false); haptic("select"); }}>Map</button>
              <button type="button" role="radio" aria-checked={streets} onClick={() => { setStreets(true); haptic("select"); }}>Streets</button>
            </div>
          )}
        </div>

        <div className="tp-days" role="radiogroup" aria-label="Day" data-testid="trip-days">
          <button type="button" role="radio" aria-checked={!day} className="tp-day" onClick={() => { setDay(null); setActive(-1); haptic("select"); }}><b>All</b><small>{trip.days.length} days</small></button>
          {trip.days.map((d, k) => (
            <button key={d.day} type="button" role="radio" aria-checked={day === d.day} aria-label={`Day ${k + 1}, ${dayLabel(d.day)}${dayPlace(trip, d.day) ? `, ${dayPlace(trip, d.day)}` : ""}`} className="tp-day"
              onClick={() => { setDay(d.day); setActive(-1); haptic("select"); }}>
              <b>D{k + 1}</b><small>{dayPlace(trip, d.day) || dayLabel(d.day)}</small>
            </button>
          ))}
        </div>
        </>}

        <div className="tp-head">
          <span className="dk-eyebrow-c tp-when">{fmtRange(trip.start, trip.end)}{trip.sub ? ` · ${trip.sub}` : ""}</span>
          <h1 className="dk-serif tp-h">{trip.title}</h1>
        </div>

        <dl className="tp-stats" data-testid="trip-stats">
          <div><dd>{trip.days.length}</dd><dt>Days</dt></div>
          <div><dd>{trip.places.length}</dd><dt>Places</dt></div>
          <div><dd>{trip.ids.length}</dd><dt>Frames</dt></div>
          {dist >= 1 && <div><dd>{fmtKm(dist)}</dd><dt>Km</dt></div>}
        </dl>

        <div className="tp-acts">
          <button type="button" className="dk-btn-amber tp-dev" onClick={() => { setDev(true); haptic("select"); }} data-testid="trip-develop">
            <Clapperboard aria-hidden /> {day ? `Develop day ${dayNo}` : "Develop whole trip"} <small>{frames} frames</small>
          </button>
          <ShareTrip trip={trip} items={items} />
        </div>

        {trip.places.length === 0 ? (
          <div className="tp-grid" data-testid="trip-photos">
            {trip.ids.map((id) => { const it = items.get(id); return it && <TripThumb key={id} id={id} blob={it.blob} />; })}
          </div>
        ) : (
        <ol className="tp-places">
          {shown.map(({ p, i }, k) => {
            const looks = [...new Set(p.ids.map((id) => { const it = items.get(id); return it ? codeFor(it) : null; }).filter(Boolean))];
            const cam = items.get(p.ids[0])?.info?.model;
            const newDay = k === 0 || shown[k - 1].p.day !== p.day;
            const dk = trip.days.findIndex((d) => d.day === p.day);
            return (
              <li key={i} ref={(el) => { cards.current[i] = el; }} className="tp-li">
                {newDay && <h2 className="tp-dayh"><span className="dk-serif">Day {dk + 1}{dayPlace(trip, p.day) ? ` · ${dayPlace(trip, p.day)}` : ""}</span><small>{dayLabel(p.day)}</small></h2>}
                <div className={`tp-place dk-glass${i === active ? " is-on" : ""}`}>
                <button type="button" className="tp-place-h" onClick={() => pick(i)} aria-pressed={i === active}>
                  <span className="tp-num">{i + 1}</span>
                  <span className="min-w-0"><b>{p.name}</b><small>{hm(p.start)}{p.end !== p.start ? `–${hm(p.end)}` : ""} · {p.ids.length} {p.ids.length === 1 ? "frame" : "frames"}{cam ? ` · ${cam}` : ""}</small></span>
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
                </div>
              </li>
            );
          })}
        </ol>
        )}
        <p className="dk-fine tp-c">{trip.zone ? "Found from the time zone in your photos (they have no location); pin the exact spots yourself. " : ""}Places come from each photo's location, read on this device; your photos are never uploaded. Map: OpenStreetMap contributors via OpenFreeMap (it sees the area shown, not your photos).</p>
      </div>

      {dev && <DevelopTrip trip={trip} day={day} items={items} onClose={() => setDev(false)} />}
    </div>
  );
}

/* ---------- The trip film and the route card, made on this device ---------- */
function ShareTrip({ trip, items }: { trip: Trip; items: Map<string, import("@/lib/lab/gallery").GalleryItem> }) {
  const [busy, setBusy] = useState<null | "film" | "card">(null);
  const [pct, setPct] = useState(0);
  const [msg, setMsg] = useState<string | null>(null);
  const cache = useRef<{ key: string; frames: TripFrame[] } | null>(null);
  const slug = trip.title.replace(/[^\w-]+/g, "_").slice(0, 40) || "trip";
  const frames = async (share: number) => {
    const key = trip.ids.map((id) => `${id}:${items.get(id)?.params?.look ?? ""}`).join("|");
    if (cache.current?.key === key) return cache.current.frames;
    const f = await renderTrip(trip, items, (it) => codeFor(it), 24, (x) => setPct(Math.round(x * share)));
    cache.current = { key, frames: f };
    return f;
  };
  const film = async () => {
    setBusy("film"); setMsg(null); setPct(0); haptic("select");
    try {
      const f = await frames(35);
      const { blob, ext } = await tripFilm(trip, f, (x) => setPct(35 + Math.round(x * 65)));
      const how = await deliverFiles([new File([blob], `${slug}_trip_film.${ext}`, { type: blob.type })], trip.title);
      if (how === "cancelled") { setMsg(null); return; } // share sheet closed: nothing delivered, no message
      setMsg(how === "shared" ? "Shared." : "Saved to your downloads."); haptic("success");
    } catch (e) { setMsg((e as Error).message || "Couldn't make the trip film."); }
    finally { setBusy(null); }
  };
  const card = async () => {
    setBusy("card"); setMsg(null); setPct(0); haptic("select");
    try {
      const f = await frames(90);
      const png = await canvasPng(drawTripCard(trip, f));
      const how = await deliverFiles([new File([png], `${slug}_route.png`, { type: "image/png" })], trip.title);
      if (how === "cancelled") { setMsg(null); return; } // share sheet closed: nothing delivered, no message
      setMsg(how === "shared" ? "Shared." : "Saved to your downloads."); haptic("success");
    } catch (e) { setMsg((e as Error).message || "Couldn't make the route card."); }
    finally { setBusy(null); }
  };
  return (
    <>
      <div className="tp-acts2">
        <button type="button" className="dk-btn-ghost dk-glass" onClick={film} disabled={!!busy} data-testid="trip-film">
          <Film aria-hidden /> {busy === "film" ? `Making… ${pct}%` : "Make trip video"}
        </button>
        <button type="button" className="dk-btn-ghost dk-glass" onClick={card} disabled={!!busy} data-testid="trip-share">
          <Share2 aria-hidden /> {busy === "card" ? `Drawing… ${pct}%` : "Share trip"}
        </button>
      </div>
      <p className="dk-fine tp-share-note" role="status">{msg ?? "The video and the route card are made on this device. They show place names, never exact coordinates."}</p>
    </>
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
