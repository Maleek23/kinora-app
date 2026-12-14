/**
 * Land shapes for the illustrated maps: Natural Earth 1:50m land (public
 * domain), via the world-atlas 2.0.2 package, stored as quantised delta rings
 * in /media/land-50m.json (~340 KB, fetched once, only by pages with a map).
 * Everything is drawn on the device; no map service sees anything.
 */

export interface LandRing { a: Float64Array; minX: number; minY: number; maxX: number; maxY: number }

export const RAD = Math.PI / 180;
const clampLat = (lat: number) => Math.max(-85, Math.min(85, lat));
/** Web Mercator, in radians: x from longitude, y from latitude. */
export const mercXY = (p: { lat: number; lng: number }) => ({ x: p.lng * RAD, y: Math.log(Math.tan(Math.PI / 4 + (clampLat(p.lat) * RAD) / 2)) });

let rings: LandRing[] | null = null;
let loading: Promise<LandRing[]> | null = null;

/** The land rings, loaded once. Resolves to [] if the file can't be read (the map then shows sea and pins). */
export function loadLand(): Promise<LandRing[]> {
  if (rings) return Promise.resolve(rings);
  loading ??= fetch("/media/land-50m.json")
    .then((r) => { if (!r.ok) throw new Error(`land ${r.status}`); return r.json() as Promise<{ q: number; r: number[][] }>; })
    .then((j) => {
      const out: LandRing[] = [];
      for (const flat of j.r) {
        const n = flat.length / 2, a = new Float64Array(n * 2);
        let x = flat[0], y = flat[1], minX = 1e9, minY = 1e9, maxX = -1e9, maxY = -1e9;
        for (let i = 0; i < n; i++) {
          if (i) { x += flat[i * 2]; y += flat[i * 2 + 1]; }
          const m = mercXY({ lat: y / j.q, lng: x / j.q });
          a[i * 2] = m.x; a[i * 2 + 1] = m.y;
          if (m.x < minX) minX = m.x; if (m.x > maxX) maxX = m.x; if (m.y < minY) minY = m.y; if (m.y > maxY) maxY = m.y;
        }
        out.push({ a, minX, minY, maxX, maxY });
      }
      return (rings = out);
    })
    .catch(() => { loading = null; return []; });
  return loading;
}

/** The land if it has loaded, else null. */
export const landNow = () => rings;

/**
 * A view onto the Mercator plane: the point (mx, my) sits at (ox, oy) on the
 * canvas and one radian is k pixels. `clip` is the part of the canvas to fill.
 */
export interface MercView { mx: number; my: number; k: number; ox: number; oy: number; clip: { x: number; y: number; w: number; h: number } }

export const toCanvas = (v: MercView, m: { x: number; y: number }) => ({ x: v.ox + (m.x - v.mx) * v.k, y: v.oy - (m.y - v.my) * v.k });

/** Fill the land that falls in the view, with a thin coastline. Rings smaller than a pixel are skipped. */
export function drawLand(ctx: CanvasRenderingContext2D, v: MercView, fill: string, coast: string, coastWidth = 0.8) {
  const land = rings; if (!land?.length) return;
  const { k, clip } = v;
  const left = v.mx + (clip.x - v.ox) / k, right = v.mx + (clip.x + clip.w - v.ox) / k;
  const top = v.my + (v.oy - clip.y) / k, bottom = v.my + (v.oy - clip.y - clip.h) / k;
  const ox = v.ox - v.mx * k, oy = v.oy + v.my * k;
  ctx.beginPath();
  for (const r of land) {
    if (r.maxX < left || r.minX > right || r.maxY < bottom || r.minY > top) continue;
    if ((r.maxX - r.minX) * k < 0.6 && (r.maxY - r.minY) * k < 0.6) continue;
    const a = r.a, n = a.length;
    let lx = a[0] * k + ox, ly = oy - a[1] * k;
    ctx.moveTo(lx, ly);
    for (let i = 2; i < n; i += 2) {
      const x = a[i] * k + ox, y = oy - a[i + 1] * k;
      if (Math.abs(x - lx) + Math.abs(y - ly) < 0.7 && i < n - 2) continue;
      ctx.lineTo(x, y); lx = x; ly = y;
    }
    ctx.closePath();
  }
  ctx.fillStyle = fill; ctx.fill("evenodd");
  ctx.strokeStyle = coast; ctx.lineWidth = coastWidth; ctx.stroke();
}
