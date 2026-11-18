import { useEffect, useImperativeHandle, useRef, forwardRef } from "react";
import { Maximize2, Minus, Plus } from "lucide-react";
import { haptic, prefersReducedMotion } from "@/lib/motion";

/**
 * A trip map drawn on the device (docs/design/prototype: MapView): Natural
 * Earth 1:50m land (public domain, /media/land-50m.json, fetched once), the
 * route drawing in, and numbered pins. Drag to pan, pinch or scroll to zoom,
 * arrow keys and +/- too. No tiles, no map service: places never leave the phone.
 */

export interface MapPoint { lat: number; lng: number; label: string; aria: string }
export interface TripMapHandle { focus: (i: number) => void; fit: () => void }

const RAD = Math.PI / 180;
const merc = (p: { lat: number; lng: number }) => ({ x: p.lng * RAD, y: Math.log(Math.tan(Math.PI / 4 + (Math.max(-85, Math.min(85, p.lat)) * RAD) / 2)) });
type Ring = { a: Float64Array; minX: number; minY: number; maxX: number; maxY: number };

let land: Promise<Ring[]> | null = null;
function loadLand(): Promise<Ring[]> {
  land ??= fetch("/media/land-50m.json").then((r) => (r.ok ? r.json() : Promise.reject(r.status))).then((j: { q: number; r: number[][] }) => {
    const out: Ring[] = [];
    for (const flat of j.r) {
      const n = flat.length / 2, a = new Float64Array(n * 2);
      let x = flat[0], y = flat[1], minX = 1e9, minY = 1e9, maxX = -1e9, maxY = -1e9;
      for (let i = 0; i < n; i++) {
        if (i) { x += flat[i * 2]; y += flat[i * 2 + 1]; }
        const m = merc({ lat: y / j.q, lng: x / j.q });
        a[i * 2] = m.x; a[i * 2 + 1] = m.y;
        minX = Math.min(minX, m.x); maxX = Math.max(maxX, m.x); minY = Math.min(minY, m.y); maxY = Math.max(maxY, m.y);
      }
      out.push({ a, minX, minY, maxX, maxY });
    }
    return out;
  }).catch(() => []);
  return land;
}

export const TripMap = forwardRef<TripMapHandle, { points: MapPoint[]; active: number; onPin: (i: number) => void; label: string }>(
  function TripMap({ points, active, onPin, label }, ref) {
    const host = useRef<HTMLDivElement>(null);
    const cv = useRef<HTMLCanvasElement>(null);
    const pins = useRef<(HTMLButtonElement | null)[]>([]);
    const v = useRef({ cx: 0, cy: 0, k: 100, w: 300, h: 200, dpr: 1, prog: 0, rings: [] as Ring[], raf: 0, anim: 0 });
    const pts = useRef(points); pts.current = points;
    const act = useRef(active); act.current = active;

    const toScreen = (m: { x: number; y: number }) => { const s = v.current; return { x: (m.x - s.cx) * s.k + s.w / 2, y: (s.cy - m.y) * s.k + s.h / 2 }; };
    const fromScreen = (x: number, y: number) => { const s = v.current; return { x: (x - s.w / 2) / s.k + s.cx, y: s.cy - (y - s.h / 2) / s.k }; };

    const paint = () => {
      const c = cv.current?.getContext("2d"), s = v.current, el = host.current;
      if (!c || !el) return;
      const cs = getComputedStyle(el), col = (n: string, f: string) => cs.getPropertyValue(n).trim() || f;
      c.setTransform(s.dpr, 0, 0, s.dpr, 0, 0);
      c.fillStyle = col("--dk-map-sea", "#0D1315"); c.fillRect(0, 0, s.w, s.h);
      const tl = fromScreen(0, 0), br = fromScreen(s.w, s.h);
      // graticule
      c.strokeStyle = col("--dk-map-grid", "rgba(255,255,255,.05)"); c.lineWidth = 1; c.beginPath();
      const step = s.k > 8000 ? 1 : s.k > 1500 ? 5 : 15;
      for (let lon = Math.ceil(tl.x / RAD / step) * step; lon * RAD < br.x; lon += step) { const x = toScreen({ x: lon * RAD, y: 0 }).x; c.moveTo(x, 0); c.lineTo(x, s.h); }
      for (let lat = -80; lat <= 80; lat += step) { const y = toScreen(merc({ lat, lng: 0 })).y; if (y > 0 && y < s.h) { c.moveTo(0, y); c.lineTo(s.w, y); } }
      c.stroke();
      if (s.rings.length) {
        c.beginPath();
        const k = s.k, ox = s.w / 2 - s.cx * k, oy = s.h / 2 + s.cy * k;
        for (const r of s.rings) {
          if (r.maxX < tl.x || r.minX > br.x || r.maxY < br.y || r.minY > tl.y) continue;
          if ((r.maxX - r.minX) * k < 0.6 && (r.maxY - r.minY) * k < 0.6) continue;
          const a = r.a, n = a.length;
          let lx = a[0] * k + ox, ly = oy - a[1] * k; c.moveTo(lx, ly);
          for (let i = 2; i < n; i += 2) { const x = a[i] * k + ox, y = oy - a[i + 1] * k; if (Math.abs(x - lx) + Math.abs(y - ly) < 0.7 && i < n - 2) continue; c.lineTo(x, y); lx = x; ly = y; }
          c.closePath();
        }
        c.fillStyle = col("--dk-map-land", "#3A3029"); c.fill("evenodd");
        c.strokeStyle = col("--dk-map-coast", "rgba(255,200,150,.3)"); c.lineWidth = 0.8; c.stroke();
      }
      const sp = pts.current.map((p) => toScreen(merc(p)));
      if (sp.length > 1) {
        const seg: number[] = []; let total = 0;
        for (let i = 1; i < sp.length; i++) { const d = Math.hypot(sp[i].x - sp[i - 1].x, sp[i].y - sp[i - 1].y); seg.push(d); total += d; }
        const path = () => {
          c.beginPath(); c.moveTo(sp[0].x, sp[0].y); let l = total * s.prog;
          for (let i = 1; i < sp.length && l > 0; i++) { const f = Math.min(1, l / (seg[i - 1] || 1)); c.lineTo(sp[i - 1].x + (sp[i].x - sp[i - 1].x) * f, sp[i - 1].y + (sp[i].y - sp[i - 1].y) * f); l -= seg[i - 1]; }
        };
        c.lineCap = "round"; c.lineJoin = "round";
        c.strokeStyle = col("--dk-map-route-glow", "rgba(255,154,60,.3)"); c.lineWidth = 7; path(); c.stroke();
        c.strokeStyle = col("--dk-amber", "#FF9A3C"); c.lineWidth = 2.6; path(); c.stroke();
      }
      pins.current.forEach((el, i) => {
        const p = sp[i]; if (!el || !p) return;
        const shown = s.prog >= (sp.length > 1 ? i / (sp.length - 1) - 0.001 : 0);
        el.style.transform = `translate(${p.x.toFixed(1)}px,${p.y.toFixed(1)}px)`;
        el.style.opacity = shown ? "" : "0";
        el.hidden = p.x < -20 || p.x > s.w + 20 || p.y < -20 || p.y > s.h + 20;
      });
    };
    const draw = () => { cancelAnimationFrame(v.current.raf); v.current.raf = requestAnimationFrame(paint); };

    const tween = (cx: number, cy: number, k: number, dur = 520) => {
      const s = v.current; cancelAnimationFrame(s.anim);
      if (prefersReducedMotion()) { s.cx = cx; s.cy = cy; s.k = k; draw(); return; }
      const a = { cx: s.cx, cy: s.cy, lk: Math.log(s.k) }, t0 = performance.now(), lk = Math.log(k);
      const stepF = (t: number) => {
        const x = Math.min(1, (t - t0) / dur), e = x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2;
        s.cx = a.cx + (cx - a.cx) * e; s.cy = a.cy + (cy - a.cy) * e; s.k = Math.exp(a.lk + (lk - a.lk) * e);
        paint(); if (x < 1) s.anim = requestAnimationFrame(stepF);
      };
      s.anim = requestAnimationFrame(stepF);
    };
    const fit = (anim = true) => {
      const s = v.current, ms = pts.current.map(merc);
      if (!ms.length) { s.cx = 0; s.cy = 0.6; s.k = s.w / 6.4; draw(); return; }
      const x0 = Math.min(...ms.map((m) => m.x)), x1 = Math.max(...ms.map((m) => m.x)), y0 = Math.min(...ms.map((m) => m.y)), y1 = Math.max(...ms.map((m) => m.y));
      const pad = 44, padB = 56;
      const k = Math.max(60, Math.min(Math.min((s.w - pad * 2) / Math.max(x1 - x0, 0.03), Math.max(40, s.h - pad - padB) / Math.max(y1 - y0, 0.03)), 9e4));
      const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2 - (padB - pad) / 2 / k;
      if (anim) tween(cx, cy, k); else { s.cx = cx; s.cy = cy; s.k = k; draw(); }
    };
    const zoomAt = (f: number, x: number, y: number) => {
      const s = v.current, b = fromScreen(x, y);
      s.k = Math.max(60, Math.min(4e5, s.k * f));
      const a = fromScreen(x, y); s.cx += b.x - a.x; s.cy += b.y - a.y; draw();
    };

    useImperativeHandle(ref, () => ({
      fit: () => fit(true),
      focus: (i: number) => {
        const p = pts.current[i]; if (!p) return;
        const s = v.current, sc = toScreen(merc(p));
        if (sc.x < 30 || sc.x > s.w - 30 || sc.y < 30 || sc.y > s.h - 60) { const m = merc(p); tween(m.x, m.y, Math.max(s.k, 2500)); }
      },
    }));

    useEffect(() => {
      const el = cv.current!, s = v.current;
      const size = () => {
        s.w = el.offsetWidth || 300; s.h = el.offsetHeight || 200; s.dpr = Math.min(2, window.devicePixelRatio || 1);
        el.width = Math.round(s.w * s.dpr); el.height = Math.round(s.h * s.dpr);
      };
      size(); fit(false);
      let alive = true;
      loadLand().then((r) => { if (alive) { s.rings = r; draw(); } });
      // the route draws in, pins land in order
      if (prefersReducedMotion()) { s.prog = 1; draw(); } else {
        s.prog = 0; let t0 = 0;
        const stepF = (t: number) => { if (!alive) return; t0 ||= t; s.prog = Math.min(1, (t - t0) / 1600); paint(); if (s.prog < 1) requestAnimationFrame(stepF); };
        setTimeout(() => alive && requestAnimationFrame(stepF), 250);
      }
      const ro = new ResizeObserver(() => { const w = s.w; size(); if (Math.abs(s.w - w) > 2) fit(false); draw(); });
      ro.observe(el);

      // drag to pan, two fingers to pinch
      const ptrs = new Map<number, { x: number; y: number }>();
      const local = (e: PointerEvent | WheelEvent) => { const r = el.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
      const down = (e: PointerEvent) => { el.setPointerCapture(e.pointerId); ptrs.set(e.pointerId, local(e)); cancelAnimationFrame(s.anim); };
      const move = (e: PointerEvent) => {
        const prev = ptrs.get(e.pointerId); if (!prev) return;
        const p = local(e);
        if (ptrs.size === 1) { s.cx -= (p.x - prev.x) / s.k; s.cy += (p.y - prev.y) / s.k; ptrs.set(e.pointerId, p); draw(); return; }
        const o = [...ptrs.entries()].find(([id]) => id !== e.pointerId)?.[1]; ptrs.set(e.pointerId, p);
        if (!o) return;
        const d0 = Math.hypot(prev.x - o.x, prev.y - o.y), d1 = Math.hypot(p.x - o.x, p.y - o.y);
        if (d0 > 4) zoomAt(d1 / d0, (p.x + o.x) / 2, (p.y + o.y) / 2);
      };
      const up = (e: PointerEvent) => ptrs.delete(e.pointerId);
      const wheel = (e: WheelEvent) => { e.preventDefault(); const p = local(e); zoomAt(Math.exp(-e.deltaY * 0.0022), p.x, p.y); };
      const key = (e: KeyboardEvent) => {
        const st = 40 / s.k;
        if (e.key === "ArrowLeft") s.cx -= st; else if (e.key === "ArrowRight") s.cx += st; else if (e.key === "ArrowUp") s.cy += st; else if (e.key === "ArrowDown") s.cy -= st;
        else if (e.key === "+" || e.key === "=") zoomAt(1.4, s.w / 2, s.h / 2); else if (e.key === "-") zoomAt(1 / 1.4, s.w / 2, s.h / 2); else return;
        e.preventDefault(); draw();
      };
      el.addEventListener("pointerdown", down); el.addEventListener("pointermove", move);
      el.addEventListener("pointerup", up); el.addEventListener("pointercancel", up);
      el.addEventListener("wheel", wheel, { passive: false }); el.addEventListener("keydown", key);
      return () => {
        alive = false; ro.disconnect(); cancelAnimationFrame(s.raf); cancelAnimationFrame(s.anim);
        el.removeEventListener("pointerdown", down); el.removeEventListener("pointermove", move);
        el.removeEventListener("pointerup", up); el.removeEventListener("pointercancel", up);
        el.removeEventListener("wheel", wheel); el.removeEventListener("keydown", key);
      };
    }, [points]); // eslint-disable-line react-hooks/exhaustive-deps

    useEffect(() => { draw(); }, [active]); // eslint-disable-line react-hooks/exhaustive-deps

    return (
      <div ref={host} className="tm">
        <canvas ref={cv} tabIndex={0} aria-label={`${label}. Drag to pan, pinch or scroll to zoom, arrow keys pan, plus and minus zoom.`} />
        <div className="tm-pins">
          {points.map((p, i) => (
            <button key={i} ref={(el) => { pins.current[i] = el; }} type="button" className={`tm-pin${i === active ? " is-on" : ""}`} aria-label={p.aria} aria-pressed={i === active} onClick={() => { haptic("select"); onPin(i); }}>
              {p.label}
            </button>
          ))}
        </div>
        <div className="tm-ctrl">
          <button type="button" className="tm-btn" aria-label="Zoom in" onClick={() => { const s = v.current; zoomAt(1.6, s.w / 2, s.h / 2); haptic("tick"); }}><Plus aria-hidden /></button>
          <button type="button" className="tm-btn" aria-label="Zoom out" onClick={() => { const s = v.current; zoomAt(1 / 1.6, s.w / 2, s.h / 2); haptic("tick"); }}><Minus aria-hidden /></button>
        </div>
        <button type="button" className="tm-fit" onClick={() => { fit(true); haptic("select"); }}><Maximize2 aria-hidden />Fit trip</button>
        <span className="tm-attr">Natural Earth</span>
      </div>
    );
  },
);
