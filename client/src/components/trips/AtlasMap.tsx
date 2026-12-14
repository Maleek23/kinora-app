import { forwardRef, useEffect, useImperativeHandle, useRef } from "react";
import { Maximize2, Minus, Plus } from "lucide-react";
import { haptic, prefersReducedMotion } from "@/lib/motion";
import { drawLand, landNow, loadLand, mercXY, RAD } from "@/lib/trips/land";
import type { MapPoint, TripMapHandle } from "./TripMap";

/**
 * The illustrated map: land and sea drawn on a canvas from Natural Earth
 * shapes, with the route and pins on top. It works offline, sees nothing and
 * reads at country level (Japan, the Baltic) as well as city level; the street
 * map (TripMap) is there for exact spots.
 */

type Pad = { top: number; bottom: number; left: number; right: number };

export const AtlasMap = forwardRef<TripMapHandle, {
  points: MapPoint[]; active: number; onPin: (i: number) => void; label: string;
  route?: boolean; fitLabel?: string; fitIdx?: number[] | null; pad?: Pad;
  /** Place names drawn on the map once it is zoomed in to region level. */
  cityLabels?: { n: string; lat: number; lng: number }[];
  /** Draw the route in when the map first shows. */
  animate?: boolean;
  /** The most it zooms in when fitting (pixels per radian). Keeps one place from filling the map with sea. */
  maxFitK?: number;
  /** When zoomed in to a few degrees, a small map of the country in the corner with the view marked, named by this. */
  locator?: string | boolean;
  /** How far down the locator sits (px), to clear controls laid over the map. */
  locatorTop?: number;
}>(function AtlasMap({ points, active, onPin, label, route = true, fitLabel = "Fit trip", fitIdx = null, pad = { top: 46, bottom: 62, left: 40, right: 52 }, cityLabels, animate = true, maxFitK = 60000, locator = false, locatorTop = 10 }, ref) {
  const host = useRef<HTMLDivElement>(null);
  const cv = useRef<HTMLCanvasElement>(null);
  const pins = useRef<(HTMLButtonElement | null)[]>([]);
  const view = useRef({ k: 400, cx: 0, cy: 0.6, w: 300, h: 200, dpr: 1, prog: animate && !prefersReducedMotion() ? 0 : 1 });
  const raf = useRef(0), tw = useRef(0);
  const ptrs = useRef(new Map<number, { x: number; y: number }>());
  const latest = useRef({ points, active, route, cityLabels, locator, locatorTop }); latest.current = { points, active, route, cityLabels, locator, locatorTop };

  const toScreen = (m: { x: number; y: number }) => { const v = view.current; return { x: (m.x - v.cx) * v.k + v.w / 2, y: (v.cy - m.y) * v.k + v.h / 2 }; };
  const fromScreen = (x: number, y: number) => { const v = view.current; return { x: (x - v.w / 2) / v.k + v.cx, y: v.cy - (y - v.h / 2) / v.k }; };

  const paint = () => {
    const c = cv.current?.getContext("2d"), el = host.current; if (!c || !el) return;
    const v = view.current, { w, h } = v, { points: pts, active: act, route: rt, cityLabels: labs, locator: loc, locatorTop: locTop } = latest.current;
    const cs = getComputedStyle(el), col = (n: string, f: string) => cs.getPropertyValue(n).trim() || f;
    c.setTransform(v.dpr, 0, 0, v.dpr, 0, 0);
    c.fillStyle = col("--dk-map-sea", "#0D1315"); c.fillRect(0, 0, w, h);
    // graticule
    const tl = fromScreen(0, 0), br = fromScreen(w, h);
    const step = v.k > 8000 ? 1 : v.k > 1500 ? 5 : 15;
    c.strokeStyle = col("--dk-map-grid", "rgba(255,255,255,.05)"); c.lineWidth = 1; c.beginPath();
    for (let lon = Math.ceil(tl.x / RAD / step) * step; lon * RAD < br.x; lon += step) { const x = toScreen({ x: lon * RAD, y: 0 }).x; c.moveTo(x, 0); c.lineTo(x, h); }
    for (let lat = -80; lat <= 80; lat += step) { const y = toScreen(mercXY({ lat, lng: 0 })).y; if (y > 0 && y < h) { c.moveTo(0, y); c.lineTo(w, y); } }
    c.stroke();
    drawLand(c, { mx: v.cx, my: v.cy, k: v.k, ox: w / 2, oy: h / 2, clip: { x: 0, y: 0, w, h } }, col("--dk-map-land", "#3A3029"), col("--dk-map-coast", "rgba(255,200,150,.3)"));
    const sp = pts.map((p) => toScreen(mercXY(p)));
    if (rt && sp.length > 1) {
      const seg = sp.slice(1).map((p, i) => Math.hypot(p.x - sp[i].x, p.y - sp[i].y)), total = seg.reduce((s, d) => s + d, 0);
      const path = () => {
        c.beginPath(); c.moveTo(sp[0].x, sp[0].y); let l = total * v.prog;
        for (let i = 1; i < sp.length && l > 0; i++) { const f = Math.min(1, l / (seg[i - 1] || 1)); c.lineTo(sp[i - 1].x + (sp[i].x - sp[i - 1].x) * f, sp[i - 1].y + (sp[i].y - sp[i - 1].y) * f); l -= seg[i - 1]; }
      };
      c.lineCap = "round"; c.lineJoin = "round";
      c.strokeStyle = col("--dk-map-route-glow", "rgba(255,154,60,.32)"); c.lineWidth = 7; path(); c.stroke();
      c.strokeStyle = col("--dk-amber", "#FF9A3C"); c.lineWidth = 2.6; path(); c.stroke();
    }
    if (labs?.length && v.k > 2500) {
      c.font = "600 10px 'Barlow Condensed', 'Arial Narrow', sans-serif"; c.fillStyle = col("--dk-map-text", "rgba(255,220,190,.6)");
      c.fillStyle = col("--dk-map-text", "rgba(255,220,190,.6)");
      for (const ct of labs) { const s = toScreen(mercXY(ct)); if (s.x > 0 && s.x < w - 40 && s.y > 12 && s.y < h) { c.beginPath(); c.arc(s.x, s.y, 1.6, 0, 7); c.fill(); c.fillText(ct.n.toUpperCase(), s.x + 5, s.y - 4); } }
    }
    // the locator: the country around the view, with the view marked
    if (loc && w / v.k / RAD < 8) {
      const lw = Math.min(118, Math.round(w * 0.3)), lh = Math.round(lw * 0.8), lx = 10, ly = locTop;
      const lk = lw / (26 * RAD);
      c.save(); c.beginPath(); c.roundRect(lx, ly, lw, lh, 12); c.clip();
      c.fillStyle = col("--dk-map-sea", "#0D1315"); c.fillRect(lx, ly, lw, lh);
      drawLand(c, { mx: v.cx, my: v.cy, k: lk, ox: lx + lw / 2, oy: ly + lh / 2, clip: { x: lx, y: ly, w: lw, h: lh } }, col("--dk-map-land", "#3A3029"), col("--dk-map-coast", "rgba(255,200,150,.3)"), 0.6);
      const amber = col("--dk-amber", "#FF9A3C"), rw = (w / v.k) * lk, rh = (h / v.k) * lk;
      c.strokeStyle = amber; c.fillStyle = amber; c.lineWidth = 1.5;
      if (rw > 7) c.strokeRect(lx + lw / 2 - rw / 2, ly + lh / 2 - rh / 2, rw, rh);
      else { c.beginPath(); c.arc(lx + lw / 2, ly + lh / 2, 3, 0, 7); c.fill(); c.beginPath(); c.arc(lx + lw / 2, ly + lh / 2, 7, 0, 7); c.stroke(); }
      if (typeof loc === "string") {
        c.font = "600 9px 'Barlow Condensed', 'Arial Narrow', sans-serif"; c.fillStyle = col("--dk-map-text", "rgba(255,220,190,.6)");
        c.fillText(loc.toUpperCase().split("").join("\u200A"), lx + 7, ly + lh - 7);
      }
      c.restore();
      c.strokeStyle = col("--dk-glass-line", "rgba(255,255,255,.18)"); c.lineWidth = 1; c.beginPath(); c.roundRect(lx + 0.5, ly + 0.5, lw - 1, lh - 1, 12); c.stroke();
    }
    pins.current.forEach((el2, i) => {
      if (!el2 || !sp[i]) return;
      const s = sp[i], shown = v.prog >= (sp.length > 1 ? i / (sp.length - 1) - 0.001 : 0);
      el2.style.transform = `translate(${s.x.toFixed(1)}px,${s.y.toFixed(1)}px)`;
      el2.style.opacity = shown ? "" : "0";
      el2.hidden = s.x < -30 || s.x > w + 30 || s.y < -30 || s.y > h + 30;
      el2.classList.toggle("is-on", i === act);
    });
  };
  const draw = () => { cancelAnimationFrame(raf.current); raf.current = requestAnimationFrame(paint); };

  const tween = (cx: number, cy: number, k: number, dur = 520) => {
    cancelAnimationFrame(tw.current);
    const v = view.current;
    if (prefersReducedMotion()) { Object.assign(v, { cx, cy, k }); draw(); return; }
    const a = { cx: v.cx, cy: v.cy, lk: Math.log(v.k) }, lk = Math.log(k), t0 = performance.now();
    const stepF = (t: number) => {
      const x = Math.min(1, (t - t0) / dur), e = x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2;
      v.cx = a.cx + (cx - a.cx) * e; v.cy = a.cy + (cy - a.cy) * e; v.k = Math.exp(a.lk + (lk - a.lk) * e);
      paint(); if (x < 1) tw.current = requestAnimationFrame(stepF);
    };
    tw.current = requestAnimationFrame(stepF);
  };
  const fit = (anim = true) => {
    const v = view.current, { points: pts } = latest.current;
    const ps = fitIdx?.length ? fitIdx.map((i) => pts[i]).filter(Boolean) : pts;
    if (!ps.length) { Object.assign(v, { cx: 0, cy: 0.6, k: v.w / 6.4 }); draw(); return; }
    const ms = ps.map(mercXY);
    const x0 = Math.min(...ms.map((m) => m.x)), x1 = Math.max(...ms.map((m) => m.x)), y0 = Math.min(...ms.map((m) => m.y)), y1 = Math.max(...ms.map((m) => m.y));
    let k = Math.min((v.w - pad.left - pad.right) / Math.max(x1 - x0, 4e-4), Math.max(40, v.h - pad.top - pad.bottom) / Math.max(y1 - y0, 4e-4));
    k = Math.max(v.w / 6.6, Math.min(k, maxFitK));
    const cx = (x0 + x1) / 2 + (pad.right - pad.left) / 2 / k, cy = (y0 + y1) / 2 - (pad.bottom - pad.top) / 2 / k;
    if (anim) tween(cx, cy, k); else { Object.assign(v, { cx, cy, k }); draw(); }
  };
  const zoomAt = (f: number, x: number, y: number) => {
    const v = view.current, before = fromScreen(x, y);
    v.k = Math.max(v.w / 6.6, Math.min(4e5, v.k * f));
    const after = fromScreen(x, y); v.cx += before.x - after.x; v.cy += before.y - after.y; draw();
  };

  useImperativeHandle(ref, () => ({
    focus: (i) => { const p = latest.current.points[i]; if (!p) return; const m = mercXY(p), v = view.current; tween(m.x, m.y, Math.max(v.k, Math.min(maxFitK, 20000))); },
    fit: () => fit(true),
  }));

  // size, resize, first fit, land, route draw-in
  useEffect(() => {
    const el = host.current, c = cv.current; if (!el || !c) return;
    let first = true;
    const size = () => {
      const v = view.current, w0 = v.w;
      v.w = c.offsetWidth || 300; v.h = c.offsetHeight || 200; v.dpr = Math.min(2, window.devicePixelRatio || 1);
      c.width = Math.round(v.w * v.dpr); c.height = Math.round(v.h * v.dpr);
      if (first || Math.abs(v.w - w0) > 2) { first = false; fit(false); } else draw();
    };
    size();
    const ro = new ResizeObserver(size); ro.observe(el);
    loadLand().then(draw);
    let a = 0, t0 = 0;
    const v = view.current;
    const grow = (t: number) => { t0 ||= t; v.prog = Math.min(1, (t - t0) / 1600); paint(); if (v.prog < 1) a = requestAnimationFrame(grow); };
    const startT = v.prog < 1 ? window.setTimeout(() => { a = requestAnimationFrame(grow); }, 250) : 0;
    return () => { ro.disconnect(); cancelAnimationFrame(raf.current); cancelAnimationFrame(tw.current); cancelAnimationFrame(a); clearTimeout(startT); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // re-fit when the set of places or the chosen subset changes; repaint otherwise
  const placeKey = points.map((p) => `${p.lat.toFixed(5)},${p.lng.toFixed(5)}`).join("|") + "#" + (fitIdx?.join(",") ?? "");
  const fitted = useRef("");
  useEffect(() => { if (fitted.current !== placeKey) { const anim = fitted.current !== ""; fitted.current = placeKey; fit(anim); } else draw(); }); // eslint-disable-line react-hooks/exhaustive-deps

  // pan, pinch, wheel, keys
  useEffect(() => {
    const c = cv.current; if (!c) return;
    const local = (e: PointerEvent | WheelEvent) => { const r = c.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
    const down = (e: PointerEvent) => { c.setPointerCapture(e.pointerId); ptrs.current.set(e.pointerId, local(e)); cancelAnimationFrame(tw.current); c.classList.add("is-drag"); };
    const move = (e: PointerEvent) => {
      const m = ptrs.current, prev = m.get(e.pointerId); if (!prev) return;
      const p = local(e), v = view.current;
      if (m.size === 1) { v.cx -= (p.x - prev.x) / v.k; v.cy += (p.y - prev.y) / v.k; m.set(e.pointerId, p); draw(); return; }
      const o = [...m.entries()].find(([id]) => id !== e.pointerId)![1];
      const d0 = Math.hypot(prev.x - o.x, prev.y - o.y), d1 = Math.hypot(p.x - o.x, p.y - o.y);
      m.set(e.pointerId, p); if (d0 > 4) zoomAt(d1 / d0, (p.x + o.x) / 2, (p.y + o.y) / 2);
    };
    const up = (e: PointerEvent) => { ptrs.current.delete(e.pointerId); if (!ptrs.current.size) c.classList.remove("is-drag"); };
    const wheel = (e: WheelEvent) => { e.preventDefault(); const p = local(e); zoomAt(Math.exp(-e.deltaY * 0.0022), p.x, p.y); };
    const key = (e: KeyboardEvent) => {
      const v = view.current, st = 40 / v.k;
      if (e.key === "ArrowLeft") v.cx -= st; else if (e.key === "ArrowRight") v.cx += st; else if (e.key === "ArrowUp") v.cy += st; else if (e.key === "ArrowDown") v.cy -= st;
      else if (e.key === "+" || e.key === "=") zoomAt(1.4, v.w / 2, v.h / 2); else if (e.key === "-") zoomAt(1 / 1.4, v.w / 2, v.h / 2); else return;
      e.preventDefault(); draw();
    };
    c.addEventListener("pointerdown", down); c.addEventListener("pointermove", move); c.addEventListener("pointerup", up); c.addEventListener("pointercancel", up);
    c.addEventListener("wheel", wheel, { passive: false }); c.addEventListener("keydown", key);
    return () => { c.removeEventListener("pointerdown", down); c.removeEventListener("pointermove", move); c.removeEventListener("pointerup", up); c.removeEventListener("pointercancel", up); c.removeEventListener("wheel", wheel); c.removeEventListener("keydown", key); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div ref={host} className="am" data-testid="atlas-map">
      <canvas ref={cv} tabIndex={0} aria-label={`${label}. Drag to pan, pinch or scroll to zoom, arrow keys pan, plus and minus zoom.`} />
      <div className="am-pins">
        {points.map((p, i) => (
          <button key={i} ref={(el) => { pins.current[i] = el; }} type="button" className={`tm-pin${p.thumb ? " is-ph" : ""}${p.label.length > 2 && !p.thumb ? " is-wide" : ""}`} aria-label={p.aria}
            onClick={(e) => { e.stopPropagation(); haptic("select"); onPin(i); }}>
            {p.thumb ? <><img src={p.thumb} alt="" decoding="async" />{p.label !== "1" && <span>{p.label}</span>}</> : p.label}
          </button>
        ))}
      </div>
      <div className="tm-ctrl">
        <button type="button" className="tm-btn" aria-label="Zoom in" onClick={() => { const v = view.current; zoomAt(1.6, v.w / 2, v.h / 2); haptic("tick"); }}><Plus aria-hidden /></button>
        <button type="button" className="tm-btn" aria-label="Zoom out" onClick={() => { const v = view.current; zoomAt(1 / 1.6, v.w / 2, v.h / 2); haptic("tick"); }}><Minus aria-hidden /></button>
      </div>
      {points.length > 0 && <button type="button" className="tm-fit" onClick={() => { fit(true); haptic("select"); }}><Maximize2 aria-hidden />{fitLabel}</button>}
      <span className="am-attr" aria-hidden="true">Natural Earth</span>
    </div>
  );
});

/** True once the land shapes are in memory (for canvases drawn outside a map, like the trip film). */
export const atlasReady = () => !!landNow()?.length;
