import { useEffect, useImperativeHandle, useRef, forwardRef, useState } from "react";
import { Maximize2, Minus, Plus } from "lucide-react";
import type { Map as MlMap, Marker, LngLatBoundsLike } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { haptic, prefersReducedMotion } from "@/lib/motion";

/**
 * A trip map: a real street map (OpenStreetMap data, served by OpenFreeMap,
 * free and keyless) with streets, place names and borders, numbered pins and
 * the route between them. The map service sees which area is shown, never the
 * photos. In pin mode a tap returns that spot (to place photos exactly).
 */

export interface MapPoint { lat: number; lng: number; label: string; aria: string; /** A photo for the pin (the photo map); the label becomes its count. */ thumb?: string }
export interface TripMapHandle { focus: (i: number) => void; fit: () => void }

export const MAP_STYLE = "https://tiles.openfreemap.org/styles/dark";

/** The stock dark style draws names and borders in grey on near-black; lift them so cities, streets and borders read. */
const LABELS: [RegExp, string][] = [
  [/^place_(country|state|city)/, "#EAE3DC"],
  [/^place_/, "#C9C0B7"],
  [/^highway_name/, "#A39A92"],
  [/^water_name/, "#7E9BB0"],
];
function tune(m: MlMap) {
  for (const l of m.getStyle()?.layers ?? []) {
    try {
      if (l.type === "symbol") {
        const c = LABELS.find(([re]) => re.test(l.id))?.[1];
        if (c) { m.setPaintProperty(l.id, "text-color", c); m.setPaintProperty(l.id, "text-halo-color", "rgba(10,8,7,0.9)"); m.setPaintProperty(l.id, "text-halo-width", 1.4); }
      } else if (l.type === "line" && l.id.startsWith("boundary_")) {
        const country = l.id.includes("country");
        m.setPaintProperty(l.id, "line-color", country ? "#9C8F84" : "#6B625B");
      }
    } catch { /* a layer the style no longer has */ }
  }
}

export const TripMap = forwardRef<TripMapHandle, {
  points: MapPoint[]; active: number; onPin: (i: number) => void; label: string;
  /** Pin mode: the next tap on the map returns its coordinates. */
  onPick?: (p: { lat: number; lng: number }) => void;
  /** Draw the route between the points (trips); off for the photo map. */
  route?: boolean;
  /** Text on the fit button. */
  fitLabel?: string;
  /** Fit only these points (indexes) instead of all of them; the map moves when it changes. */
  fitIdx?: number[] | null;
  /** Room to keep clear around the fitted points, for whatever floats over the map. */
  pad?: { top: number; bottom: number; left: number; right: number };
}>(
  function TripMap({ points, active, onPin, label, onPick, route = true, fitLabel = "Fit trip", fitIdx = null, pad = { top: 56, bottom: 72, left: 48, right: 48 } }, ref) {
    const host = useRef<HTMLDivElement>(null);
    const map = useRef<MlMap | null>(null);
    const markers = useRef<Marker[]>([]);
    const pick = useRef(onPick); pick.current = onPick;
    const [failed, setFailed] = useState(false);
    const [ready, setReady] = useState(false);
    const fitted = useRef("");

    const bounds = (): LngLatBoundsLike | null => {
      const ps = fitIdx?.length ? fitIdx.map((i) => points[i]).filter(Boolean) : points;
      if (!ps.length) return null;
      const lngs = ps.map((p) => p.lng), lats = ps.map((p) => p.lat);
      return [[Math.min(...lngs), Math.min(...lats)], [Math.max(...lngs), Math.max(...lats)]];
    };
    const fit = (anim = true) => {
      const m = map.current, b = bounds(); if (!m || !b) return;
      const [[w, so], [e, n]] = b as [[number, number], [number, number]];
      const opts = { padding: pad, maxZoom: 15 };
      // Photos on several continents can be wider than the map at any zoom: then show them all at the widest view
      const cam = m.cameraForBounds(b, opts) ?? { center: [(w + e) / 2, (so + n) / 2] as [number, number], zoom: m.getMinZoom() };
      const zoom = Math.max(cam.zoom ?? 0, m.getMinZoom());
      if (anim && !prefersReducedMotion()) m.easeTo({ ...cam, zoom, duration: 700 }); else m.jumpTo({ ...cam, zoom });
    };

    useImperativeHandle(ref, () => ({
      focus: (i) => { const p = points[i], m = map.current; if (p && m) m.flyTo({ center: [p.lng, p.lat], zoom: Math.max(m.getZoom(), 15), duration: prefersReducedMotion() ? 0 : 700 }); },
      fit: () => fit(true),
    }), [points]); // eslint-disable-line react-hooks/exhaustive-deps

    // Create the map once (MapLibre loads on demand, so pages without a map stay light)
    useEffect(() => {
      let alive = true;
      (async () => {
        try {
          const ml = await import("maplibre-gl");
          if (!alive || !host.current) return;
          // Its tile worker is served as a plain static file (scripts/copy-maplibre-worker.mjs)
          ml.setWorkerUrl(new URL("/vendor/maplibre-gl/maplibre-gl-worker.mjs", window.location.href).href);
          const m = new ml.Map({
            container: host.current, style: MAP_STYLE, attributionControl: { compact: true },
            center: points[0] ? [points[0].lng, points[0].lat] : [0, 20], zoom: points[0] ? 11 : 1.3,
            dragRotate: false, pitchWithRotate: false,
          });
          m.touchZoomRotate.disableRotation();
          map.current = m;
          m.on("error", (e) => { if (/fetch|network/i.test(String((e as unknown as { error?: { message?: string } }).error?.message ?? ""))) setFailed(true); });
          m.on("load", () => { tune(m); if (alive) setReady(true); });
          m.on("click", (e) => { if (pick.current) { haptic("success"); pick.current({ lat: e.lngLat.lat, lng: e.lngLat.lng }); } });
        } catch { if (alive) setFailed(true); }
      })();
      return () => { alive = false; markers.current.forEach((mk) => mk.remove()); markers.current = []; map.current?.remove(); map.current = null; };
    }, []); // eslint-disable-line react-hooks/exhaustive-deps

    // Pins and the route, whenever the points change
    useEffect(() => {
      const m = map.current; if (!m || !ready) return;
      let alive = true;
      (async () => {
        const ml = await import("maplibre-gl");
        if (!alive) return;
        markers.current.forEach((mk) => mk.remove());
        markers.current = points.map((p, i) => {
          const el = document.createElement("button");
          el.type = "button"; el.className = `tm-pin${p.thumb ? " is-ph" : ""}${i === active ? " is-on" : ""}`; el.setAttribute("aria-label", p.aria);
          if (p.thumb) {
            const img = document.createElement("img"); img.src = p.thumb; img.alt = ""; img.decoding = "async"; el.appendChild(img);
            if (p.label !== "1") { const n = document.createElement("span"); n.textContent = p.label; el.appendChild(n); }
          } else el.textContent = p.label;
          el.addEventListener("click", (ev) => { ev.stopPropagation(); haptic("select"); onPin(i); });
          return new ml.Marker({ element: el }).setLngLat([p.lng, p.lat]).addTo(m);
        });
        const line = { type: "Feature" as const, properties: {}, geometry: { type: "LineString" as const, coordinates: route ? points.map((p) => [p.lng, p.lat]) : [] } };
        const src = m.getSource("kn-route") as { setData?: (d: unknown) => void } | undefined;
        if (src?.setData) src.setData(line);
        else {
          m.addSource("kn-route", { type: "geojson", data: line });
          m.addLayer({ id: "kn-route-glow", type: "line", source: "kn-route", paint: { "line-color": "#FF9A3C", "line-opacity": 0.3, "line-width": 8 }, layout: { "line-cap": "round", "line-join": "round" } });
          m.addLayer({ id: "kn-route", type: "line", source: "kn-route", paint: { "line-color": "#FF9A3C", "line-width": 2.6 }, layout: { "line-cap": "round", "line-join": "round" } });
        }
        // Fit when the set of places changes, not when a pin only gains its photo
        const key = points.map((p) => `${p.lat},${p.lng}`).join("|");
        if (key !== fitted.current) { fitted.current = key; fit(false); }
      })();
      return () => { alive = false; };
    }, [points, ready]); // eslint-disable-line react-hooks/exhaustive-deps

    useEffect(() => { markers.current.forEach((mk, i) => mk.getElement().classList.toggle("is-on", i === active)); }, [active]);
    const fitKey = fitIdx?.join(",") ?? "";
    useEffect(() => { if (ready) fit(true); }, [fitKey]); // eslint-disable-line react-hooks/exhaustive-deps
    useEffect(() => { const el = map.current?.getCanvas(); if (el) el.style.cursor = onPick ? "crosshair" : ""; }, [onPick]);

    return (
      <div className={`tm${onPick ? " is-picking" : ""}`}>
        <div ref={host} className="tm-gl" role="region" aria-label={`${label}. Drag to pan, pinch or scroll to zoom.`} />
        {failed && <p className="tm-fail">The map couldn't load. Check your connection; your trip is still listed below.</p>}
        <div className="tm-ctrl">
          <button type="button" className="tm-btn" aria-label="Zoom in" onClick={() => { map.current?.zoomIn(); haptic("tick"); }}><Plus aria-hidden /></button>
          <button type="button" className="tm-btn" aria-label="Zoom out" onClick={() => { map.current?.zoomOut(); haptic("tick"); }}><Minus aria-hidden /></button>
        </div>
        {points.length > 0 && <button type="button" className="tm-fit" onClick={() => { fit(true); haptic("select"); }}><Maximize2 aria-hidden />{fitLabel}</button>}
        {onPick && <span className="tm-pickhint">Tap the map where you took it</span>}
      </div>
    );
  },
);
