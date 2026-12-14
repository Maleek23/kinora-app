/**
 * A trip, made to share: a route card (4:5) and a vertical trip film (9:16).
 * The route is drawn over Natural Earth land shapes bundled with the app (no
 * map tiles, no map service), so both are made entirely on this device and include only what the
 * person chooses to share: the places' names and the frames they picked.
 */
import type { GalleryItem } from "@/lib/lab/gallery";
import { renderFrame } from "@/lib/lab/rollreveal";
import { pickCodec } from "@/lib/lab/beforeafter";
import { isVideo } from "@/lib/lab/video";
import { km, type Place, type Trip } from "./build";
import { drawLand, loadLand, mercXY, toCanvas, RAD, type MercView } from "./land";

const INK = "#FFF7EE", AMBER = "#FF9A3C", DIM = "rgba(255,247,238,0.55)", BG = "#0E0B09";
const cssFont = (v: string, fallback: string) => {
  try { return getComputedStyle(document.documentElement).getPropertyValue(v).trim() || fallback; } catch { return fallback; }
};
const SERIF = () => cssFont("--dk-f-serif", "Georgia, serif");
const COND = () => cssFont("--dk-f-cond", "'Arial Narrow', sans-serif");

/** Distance along the route, place to place, in km. */
export function tripKm(t: Trip): number {
  let d = 0;
  for (let i = 1; i < t.places.length; i++) d += km(t.places[i - 1], t.places[i]);
  return d;
}
export const fmtKm = (d: number) => (d >= 100 ? String(Math.round(d)) : d >= 10 ? d.toFixed(0) : d.toFixed(1));

/** The day's main place: the one with the most frames. */
export function dayPlace(t: Trip, day: string): string {
  const d = t.days.find((x) => x.day === day);
  if (!d || !d.places.length) return "";
  return [...d.places].map((i) => t.places[i]).sort((a, b) => b.ids.length - a.ids.length)[0]?.name.replace(/ · pinned$/, "") ?? "";
}

const shortDate = (d: string, opts: Intl.DateTimeFormatOptions = { day: "numeric", month: "short" }) =>
  new Date(`${d}T12:00:00`).toLocaleDateString("en-GB", opts).toUpperCase();
const range = (t: Trip) => (t.start === t.end ? shortDate(t.start, { day: "numeric", month: "short", year: "numeric" }) : `${shortDate(t.start)} – ${shortDate(t.end, { day: "numeric", month: "short", year: "numeric" })}`);

// ---------------------------------------------------------------- the route diagram

interface Box { x: number; y: number; w: number; h: number }
const merc = (lat: number) => Math.log(Math.tan(Math.PI / 4 + (Math.max(-85, Math.min(85, lat)) * Math.PI) / 360));

/** Screen positions for the places, fitted into the box with its aspect kept, and the view that puts them there. */
function project(ps: Place[], b: Box, pad = 70): { pts: { x: number; y: number }[]; view: MercView } {
  const cx = b.x + b.w / 2, cy = b.y + b.h / 2, clip = { x: b.x, y: b.y, w: b.w, h: b.h };
  if (!ps.length) return { pts: [], view: { mx: 0, my: 0.6, k: b.w / 6.4, ox: cx, oy: cy, clip } };
  const ms = ps.map(mercXY), xs = ms.map((m) => m.x), ys = ms.map((m) => m.y);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const sx = x1 - x0, sy = y1 - y0, span = Math.max(sx, sy, 1e-5);
  let k = Math.min((b.w - pad * 2) / Math.max(sx, span * 0.3), (b.h - pad * 2) / Math.max(sy, span * 0.3));
  // never closer than about half a degree across, so there's coast and land around a one-city trip
  k = Math.min(k, b.w / (0.5 * RAD));
  const view: MercView = { mx: (x0 + x1) / 2, my: (y0 + y1) / 2, k, ox: cx, oy: cy, clip };
  return { pts: ms.map((m) => toCanvas(view, m)), view };
}

const SEA = "#0D1315", LAND = "#3A3029", COAST = "rgba(255,200,150,0.3)";

/** A small locator in the panel's corner: the country or region, with the route's area marked. For trips that fit in a few degrees. */
function drawLocator(ctx: CanvasRenderingContext2D, main: MercView, b: Box) {
  const spanDeg = main.clip.w / main.k / RAD;
  if (spanDeg > 6) return;
  const w = Math.round(b.w * 0.3), h = Math.round(w * 0.82), x = b.x + b.w - w - 22, y = b.y + 22;
  const v: MercView = { mx: main.mx, my: main.my, k: w / (24 * RAD), ox: x + w / 2, oy: y + h / 2, clip: { x, y, w, h } };
  ctx.save();
  ctx.beginPath(); ctx.roundRect(x, y, w, h, 18); ctx.clip();
  ctx.fillStyle = SEA; ctx.fillRect(x, y, w, h);
  drawLand(ctx, v, "#4A3D33", COAST, 1);
  // the main panel's area
  const tl = toCanvas(v, { x: main.mx - (main.clip.w / 2) / main.k, y: main.my + (main.clip.h / 2) / main.k });
  const br = toCanvas(v, { x: main.mx + (main.clip.w / 2) / main.k, y: main.my - (main.clip.h / 2) / main.k });
  const rw = br.x - tl.x, rh = br.y - tl.y;
  ctx.strokeStyle = AMBER; ctx.lineWidth = 3;
  if (rw > 14) { ctx.strokeRect(tl.x, tl.y, rw, rh); }
  else { ctx.fillStyle = AMBER; ctx.beginPath(); ctx.arc(x + w / 2, y + h / 2, 7, 0, Math.PI * 2); ctx.fill(); ctx.beginPath(); ctx.arc(x + w / 2, y + h / 2, 15, 0, Math.PI * 2); ctx.stroke(); }
  ctx.restore();
  ctx.strokeStyle = "rgba(255,247,238,0.35)"; ctx.lineWidth = 2; ctx.beginPath(); ctx.roundRect(x, y, w, h, 18); ctx.stroke();
}

/**
 * Draw the route: a faint dot grid, the path in amber (drawn up to `progress`),
 * numbered stops and the names of the main places. `focus` picks one day's stops.
 */
function drawRoute(ctx: CanvasRenderingContext2D, t: Trip, b: Box, progress = 1, focus?: string) {
  ctx.save();
  ctx.beginPath(); ctx.roundRect(b.x, b.y, b.w, b.h, 36); ctx.clip();
  ctx.fillStyle = SEA; ctx.fillRect(b.x, b.y, b.w, b.h);
  ctx.fillStyle = "rgba(255,247,238,0.06)";
  for (let gx = b.x + 24; gx < b.x + b.w; gx += 36) for (let gy = b.y + 24; gy < b.y + b.h; gy += 36) ctx.fillRect(gx, gy, 2, 2);

  const { pts, view } = project(t.places, b);
  drawLand(ctx, view, LAND, COAST, 2);
  drawLocator(ctx, view, b);
  // the path, drawn segment by segment up to `progress`
  const segs = pts.slice(1).map((p, i) => Math.hypot(p.x - pts[i].x, p.y - pts[i].y));
  const total = segs.reduce((s, v) => s + v, 0) || 1;
  let left = total * progress;
  const path = new Path2D();
  if (pts.length) path.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length && left > 0; i++) {
    const L = segs[i - 1], f = Math.min(1, left / (L || 1));
    path.lineTo(pts[i - 1].x + (pts[i].x - pts[i - 1].x) * f, pts[i - 1].y + (pts[i].y - pts[i - 1].y) * f);
    left -= L;
  }
  ctx.lineCap = "round"; ctx.lineJoin = "round";
  ctx.strokeStyle = "rgba(255,154,60,0.28)"; ctx.lineWidth = 16; ctx.stroke(path);
  ctx.strokeStyle = AMBER; ctx.lineWidth = 5; ctx.stroke(path);

  // stops reached so far
  let reach = total * progress, labelled: { x: number; y: number }[] = [];
  pts.forEach((p, i) => {
    if (i > 0) reach -= segs[i - 1];
    if (reach < -1) return;
    const on = !focus || t.places[i].day === focus;
    ctx.globalAlpha = on ? 1 : 0.35;
    ctx.fillStyle = on ? AMBER : "#3A2C22"; ctx.beginPath(); ctx.arc(p.x, p.y, 21, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = on ? "#1A0F06" : INK; ctx.font = `700 22px ${COND()}`; ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.fillText(String(i + 1), p.x, p.y + 1);
    // a name for the first stop at each place, if there's room for it
    const name = t.places[i].name.replace(/ · pinned$/, "");
    const first = t.places.findIndex((q) => q.name === t.places[i].name) === i;
    if (on && first && !labelled.some((q) => Math.hypot(q.x - p.x, q.y - p.y) < 90) && !/°/.test(name)) {
      ctx.font = `700 24px ${COND()}`; ctx.textAlign = p.x > b.x + b.w * 0.66 ? "right" : "left";
      const tx = p.x + (ctx.textAlign === "right" ? -32 : 32);
      ctx.lineWidth = 6; ctx.strokeStyle = "rgba(14,11,9,0.85)"; ctx.strokeText(name.toUpperCase(), tx, p.y);
      ctx.fillStyle = INK; ctx.fillText(name.toUpperCase(), tx, p.y);
      labelled.push(p);
    }
    ctx.globalAlpha = 1;
  });
  labelled = [];
  ctx.restore();
  ctx.textAlign = "left"; ctx.textBaseline = "alphabetic";
}

/** The LCD stats band: days, places, frames, km. */
function drawStats(ctx: CanvasRenderingContext2D, t: Trip, b: Box) {
  const cells: [string, string][] = [[String(t.days.length), "DAYS"], [String(t.places.length), "PLACES"], [String(t.ids.length), "FRAMES"]];
  const d = tripKm(t); if (d >= 1) cells.push([fmtKm(d), "KM"]);
  ctx.fillStyle = "#0A0705"; ctx.beginPath(); ctx.roundRect(b.x, b.y, b.w, b.h, 26); ctx.fill();
  const w = b.w / cells.length;
  cells.forEach(([v, l], i) => {
    const cx = b.x + w * i + w / 2;
    if (i) { ctx.fillStyle = "rgba(255,247,238,0.1)"; ctx.fillRect(b.x + w * i, b.y + 18, 2, b.h - 36); }
    ctx.textAlign = "center";
    ctx.fillStyle = AMBER; ctx.font = `700 ${Math.round(b.h * 0.42)}px ${COND()}`; ctx.fillText(v, cx, b.y + b.h * 0.56);
    ctx.fillStyle = DIM; ctx.font = `600 ${Math.round(b.h * 0.15)}px ${COND()}`; ctx.fillText(l.split("").join(" "), cx, b.y + b.h * 0.82);
  });
  ctx.textAlign = "left";
}

function cover(ctx: CanvasRenderingContext2D, src: HTMLCanvasElement, x: number, y: number, w: number, h: number, zoom = 1) {
  const s = Math.max(w / src.width, h / src.height) * zoom;
  const sw = w / s, sh = h / s;
  ctx.drawImage(src, (src.width - sw) / 2, (src.height - sh) / 2, sw, sh, x, y, w, h);
}

function glow(ctx: CanvasRenderingContext2D, W: number, H: number, a = 1) {
  const g = ctx.createRadialGradient(W / 2, H * 0.2, 20, W / 2, H * 0.2, H * 0.8);
  g.addColorStop(0, `rgba(255,110,30,${0.22 * a})`); g.addColorStop(1, "rgba(255,110,30,0)");
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
}

// ---------------------------------------------------------------- frames

export interface TripFrame { id: string; canvas: HTMLCanvasElement; place: Place; n: number; code: string }

/** Up to `max` photos spread over the trip, each through its own edit. */
export async function renderTrip(t: Trip, items: Map<string, GalleryItem>, codeOf: (it: GalleryItem) => string | null, max = 24, onProgress?: (f: number) => void, edge = 1100): Promise<TripFrame[]> {
  await loadLand();
  const order = t.places.flatMap((p) => p.ids.map((id) => ({ id, p }))).filter(({ id }) => { const it = items.get(id); return it && !isVideo(it.blob); });
  const pick = order.length <= max ? order : Array.from({ length: max }, (_, i) => order[Math.round((i * (order.length - 1)) / (max - 1))]);
  const out: TripFrame[] = [];
  for (const [k, { id, p }] of pick.entries()) {
    const it = items.get(id)!;
    const { canvas } = await renderFrame(it, edge);
    out.push({ id, canvas, place: p, n: t.places.indexOf(p) + 1, code: codeOf(it) ?? "" });
    onProgress?.((k + 1) / pick.length);
  }
  return out;
}

// ---------------------------------------------------------------- the route card

/** A 4:5 card: title, dates, the route, the stats and four frames. */
export function drawTripCard(t: Trip, frames: TripFrame[]): HTMLCanvasElement {
  const W = 1080, H = 1350;
  const c = document.createElement("canvas"); c.width = W; c.height = H;
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = BG; ctx.fillRect(0, 0, W, H); glow(ctx, W, H, 0.8);
  ctx.fillStyle = AMBER; ctx.font = `700 30px ${COND()}`; ctx.fillText(`TRIP  ·  ${range(t)}`, 64, 96);
  ctx.fillStyle = INK; ctx.font = `400 104px ${SERIF()}`; ctx.fillText(t.title, 60, 196, W - 120);
  if (t.sub) { ctx.fillStyle = DIM; ctx.font = `500 30px ${COND()}`; ctx.fillText(t.sub.toUpperCase(), 64, 244, W - 128); }
  drawRoute(ctx, t, { x: 48, y: 282, w: W - 96, h: 540 });
  drawStats(ctx, t, { x: 48, y: 846, w: W - 96, h: 150 });
  const strip = frames.length > 4 ? [0, 1, 2, 3].map((i) => frames[Math.round((i * (frames.length - 1)) / 3)]) : frames;
  const gap = 12, sw = (W - 96 - gap * 3) / 4;
  strip.forEach((f, i) => {
    const x = 48 + i * (sw + gap), y = 1020;
    ctx.save(); ctx.beginPath(); ctx.roundRect(x, y, sw, sw * 1.12, 18); ctx.clip(); cover(ctx, f.canvas, x, y, sw, sw * 1.12); ctx.restore();
  });
  ctx.fillStyle = DIM; ctx.font = `600 24px ${COND()}`; ctx.fillText("DEVELOPED IN KINORA", 64, H - 34);
  ctx.textAlign = "right"; ctx.fillText(`${t.places.length} STOPS`, W - 64, H - 34); ctx.textAlign = "left";
  return c;
}

// ---------------------------------------------------------------- the trip film

/** The trip film, 1080×1920 at 30 fps: the route draws in, each day's frames, then the whole route and the numbers. */
export async function tripFilm(t: Trip, frames: TripFrame[], onProgress?: (f: number) => void): Promise<{ blob: Blob; ext: "mp4" | "webm" }> {
  if (typeof VideoEncoder === "undefined") throw new Error("The trip film needs a browser that can encode video: Chrome, Edge or Safari 17+.");
  if (!frames.length) throw new Error("This trip has no photos to put in a film.");
  const mb = await import("mediabunny");
  const W = 1080, H = 1920, fps = 30;
  const c = document.createElement("canvas"); c.width = W; c.height = H;
  const ctx = c.getContext("2d")!;
  const { codec, ext, bitrate, format } = await pickCodec(mb, W, H, fps);
  const target = new mb.BufferTarget();
  const output = new mb.Output({ format, target });
  const source = new mb.CanvasSource(c, { codec, bitrate });
  output.addVideoTrack(source, { frameRate: fps });
  await output.start();

  // The timeline: an opening, then per day a day card and its frames, then the end card
  type Beat = { kind: "open" | "day" | "frame" | "end"; dur: number; day?: string; k?: number; f?: TripFrame };
  const beats: Beat[] = [{ kind: "open", dur: 2.2 }];
  t.days.forEach((d, k) => {
    const fs = frames.filter((f) => f.place.day === d.day);
    if (!fs.length) return;
    beats.push({ kind: "day", dur: 1.1, day: d.day, k });
    for (const f of fs) beats.push({ kind: "frame", dur: 1.15, day: d.day, k, f });
  });
  beats.push({ kind: "end", dur: 2.6 });
  const total = beats.reduce((s, b) => s + b.dur, 0);
  const nFrames = Math.round(total * fps);
  const ease = (x: number) => x * x * (3 - 2 * x);
  const routeBox = { x: 60, y: 520, w: W - 120, h: 880 };

  let at = 0;
  const starts = beats.map((b) => { const s = at; at += b.dur; return s; });
  for (let i = 0; i < nFrames; i++) {
    const time = i / fps;
    let bi = starts.findIndex((s, j) => time >= s && time < s + beats[j].dur); if (bi < 0) bi = beats.length - 1;
    const b = beats[bi], local = time - starts[bi], p = Math.min(1, local / b.dur);
    ctx.fillStyle = "#070504"; ctx.fillRect(0, 0, W, H);
    ctx.textAlign = "center";
    if (b.kind === "open") {
      glow(ctx, W, H, ease(Math.min(1, local / 0.6)));
      ctx.globalAlpha = ease(Math.min(1, local / 0.5));
      ctx.fillStyle = AMBER; ctx.font = `700 34px ${COND()}`; ctx.fillText(`TRIP  ·  ${range(t)}`, W / 2, 300);
      ctx.fillStyle = INK; ctx.font = `400 128px ${SERIF()}`; ctx.fillText(t.title, W / 2, 440, W - 100);
      ctx.globalAlpha = 1;
      drawRoute(ctx, t, routeBox, ease(Math.min(1, Math.max(0, (local - 0.3) / 1.6))));
    } else if (b.kind === "day") {
      const a = ease(Math.min(1, local / 0.35));
      ctx.globalAlpha = a;
      ctx.fillStyle = AMBER; ctx.font = `700 40px ${COND()}`; ctx.fillText(`DAY ${b.k! + 1}  ·  ${shortDate(b.day!, { weekday: "short", day: "numeric", month: "short" })}`, W / 2, 300);
      ctx.fillStyle = INK; ctx.font = `400 120px ${SERIF()}`; ctx.fillText(dayPlace(t, b.day!) || `Day ${b.k! + 1}`, W / 2, 440, W - 100);
      drawRoute(ctx, t, routeBox, 1, b.day);
      ctx.globalAlpha = 1;
    } else if (b.kind === "frame") {
      const f = b.f!;
      const fw = W - 100, fh = Math.min(H * 0.66, fw * (f.canvas.height / f.canvas.width));
      const x = 50, y = H * 0.44 - fh / 2;
      const a = ease(Math.min(1, local / 0.25));
      ctx.globalAlpha = a;
      ctx.save(); ctx.beginPath(); ctx.roundRect(x, y, fw, fh, 28); ctx.clip();
      cover(ctx, f.canvas, x, y, fw, fh, 1 + 0.05 * p); // slow push in
      ctx.restore();
      ctx.fillStyle = AMBER; ctx.font = `700 40px ${COND()}`;
      ctx.fillText(`${String(f.n).padStart(2, "0")}  ·  ${f.place.name.replace(/ · pinned$/, "").toUpperCase()}`, W / 2, y + fh + 92, W - 100);
      ctx.fillStyle = DIM; ctx.font = `600 32px ${COND()}`;
      ctx.fillText(`DAY ${b.k! + 1}  ·  ${f.place.start.slice(11, 16)}${f.code ? `  ·  ${f.code}` : ""}`, W / 2, y + fh + 144);
      ctx.globalAlpha = 1;
    } else {
      const a = ease(Math.min(1, local / 0.5));
      glow(ctx, W, H, a);
      ctx.globalAlpha = a;
      ctx.fillStyle = INK; ctx.font = `400 112px ${SERIF()}`; ctx.fillText(t.title, W / 2, 330, W - 100);
      ctx.fillStyle = DIM; ctx.font = `600 32px ${COND()}`; ctx.fillText(range(t), W / 2, 392);
      drawRoute(ctx, t, { x: 60, y: 450, w: W - 120, h: 820 });
      drawStats(ctx, t, { x: 60, y: 1310, w: W - 120, h: 190 });
      ctx.fillStyle = DIM; ctx.font = `600 30px ${COND()}`; ctx.fillText("DEVELOPED IN KINORA", W / 2, H - 120);
      ctx.globalAlpha = 1;
    }
    ctx.textAlign = "left";
    await source.add(time, 1 / fps);
    onProgress?.(Math.min(0.99, (i + 1) / nFrames));
  }
  source.close();
  await output.finalize();
  const buf = target.buffer;
  if (!buf) throw new Error("The video couldn't be written.");
  onProgress?.(1);
  return { blob: new Blob([buf], { type: format.mimeType }), ext };
}
