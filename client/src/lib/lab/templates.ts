/**
 * Templates: finished posts you make with your own photos. Each is a look plus a
 * layout plus a size (a story, a photo dump, a film strip…). Pick photos, Kinora
 * develops each one in the look (full engine, texture included) and lays them
 * out. Built from parts the app already has: looks, the recipe card, recipe codes.
 *
 * Adding a template is adding an entry to TEMPLATES; `templateProblems` (run in
 * the tests) catches unknown looks and bad photo counts.
 */
import { LOOKS } from "./pipeline";

export type TemplateLayout = "beforeAfter" | "dump" | "strip" | "instant" | "recipe";

export interface Template {
  id: string;
  name: string;
  /** One line: what you get. */
  blurb: string;
  /** Where it's posted, for the card. */
  format: string;
  layout: TemplateLayout;
  /** The look it's made in; the person can switch to one of `alsoLooks`. */
  look: string;
  alsoLooks: string[];
  /** How many photos it takes. */
  photos: [min: number, max: number];
  size: { w: number; h: number };
  /** Sample photos for the card preview (under /media). */
  samples: string[];
  /** A caption the person can edit (instant print). */
  caption?: boolean;
}

const C = "/media/compare/", L = "/media/landing/";

export const TEMPLATES: Template[] = [
  {
    id: "before-after", name: "Before / after story", blurb: "Your shot as it came out, then with the look. The post people stop on.",
    format: "Story 9:16", layout: "beforeAfter", look: "film-p400", alsoLooks: ["kinora-k1", "film-g200", "film-500t", "style-y2k-flash"],
    photos: [1, 1], size: { w: 1080, h: 1920 }, samples: [C + "portrait-deep-woman-kuria-daylight-1280.jpg"],
  },
  {
    id: "photo-dump", name: "Photo dump", blurb: "Up to nine photos in one look, laid out as a grid.",
    format: "Post 4:5", layout: "dump", look: "film-g200", alsoLooks: ["film-p400", "kinora-k1", "style-cine-vlog", "film-500t"],
    photos: [2, 9], size: { w: 1080, h: 1350 },
    samples: [L + "tokyo-skyline-1280.webp", L + "src-canal-1280.webp", C + "food-fish-dish-restaurant-1280.jpg", L + "tokyo-tower-a-1280.webp", L + "fb-canal-1280.webp", L + "raw-tallinn-before-1280.jpg"],
  },
  {
    id: "digicam-night", name: "Digicam night out", blurb: "2000s pocket camera: hard flash colour, sensor noise, the date in the corner.",
    format: "Post 4:5", layout: "dump", look: "body-pocket-ccd", alsoLooks: ["style-y2k-flash", "body-c35-flash"],
    photos: [1, 4], size: { w: 1080, h: 1350 },
    samples: [C + "night-hongkong-neon-street-1280.jpg", L + "fb-closeup-1280.webp", C + "portrait-veryfair-redhead-daylight-1280.jpg", L + "tokyo-tower-a-1280.webp"],
  },
  {
    id: "film-strip", name: "Film strip", blurb: "Three or four frames on a strip of film, sprocket holes and all.",
    format: "Story 9:16", layout: "strip", look: "film-p400", alsoLooks: ["kinora-k1", "film-g200", "film-500t", "film-m400"],
    photos: [3, 4], size: { w: 1080, h: 1920 },
    samples: [L + "src-canal-1280.webp", C + "portrait-deep-woman-kuria-daylight-1280.jpg", L + "tokyo-tower-a-1280.webp", L + "raw-cellar-before-1280.jpg"],
  },
  {
    id: "instant-print", name: "Instant print", blurb: "One photo on an instant print, with a line written under it.",
    format: "Post 4:5", layout: "instant", look: "film-inst", alsoLooks: ["film-p400", "film-g200", "kinora-k1"],
    photos: [1, 1], size: { w: 1080, h: 1350 }, samples: [C + "portrait-veryfair-redhead-daylight-1280.jpg"], caption: true,
  },
  {
    id: "recipe-card", name: "Recipe card", blurb: "Before, after and the exact settings, with a code anyone can scan to get the look.",
    format: "Post 4:5", layout: "recipe", look: "kinora-k1", alsoLooks: ["film-p400", "film-g200", "film-500t", "style-y2k-flash", "body-pocket-ccd"],
    photos: [1, 1], size: { w: 1080, h: 1350 }, samples: [L + "tokyo-skyline-1280.webp"],
  },
];

/** What's wrong with a set of templates (empty when fine). */
export function templateProblems(list: Template[], known: Set<string> = new Set(LOOKS.map(l => l.id))): string[] {
  const out: string[] = [], ids = new Set<string>();
  for (const t of list) {
    if (ids.has(t.id)) out.push(`${t.id}: id used twice`);
    ids.add(t.id);
    for (const l of [t.look, ...t.alsoLooks]) if (!known.has(l)) out.push(`${t.id}: unknown look ${l}`);
    const [min, max] = t.photos;
    if (min < 1 || max < min) out.push(`${t.id}: photos ${min}-${max}`);
    if (t.samples.length < min) out.push(`${t.id}: needs ${min} sample photos`);
    if (t.layout === "strip" && max > 4) out.push(`${t.id}: a strip holds 4 frames`);
    if ((t.layout === "beforeAfter" || t.layout === "instant" || t.layout === "recipe") && max !== 1) out.push(`${t.id}: one photo only`);
  }
  return out;
}

export interface Cell { x: number; y: number; w: number; h: number }

/**
 * Grid cells for n photos in a w×h area: 1 fills it, 2 side by side, 3 one wide
 * on top and two below, then rows of 2 or 3 with the last row stretched.
 */
export function gridCells(n: number, w: number, h: number, gap: number): Cell[] {
  if (n <= 0) return [];
  const rowsOf = (counts: number[]): Cell[] => {
    const rh = (h - gap * (counts.length - 1)) / counts.length, out: Cell[] = [];
    counts.forEach((c, r) => {
      const cw = (w - gap * (c - 1)) / c;
      for (let i = 0; i < c; i++) out.push({ x: i * (cw + gap), y: r * (rh + gap), w: cw, h: rh });
    });
    return out;
  };
  if (n === 1) return rowsOf([1]);
  if (n === 2) return rowsOf([2]);
  if (n === 3) return rowsOf([1, 2]);
  const cols = n <= 4 ? 2 : 3, counts: number[] = [];
  for (let left = n; left > 0; left -= cols) counts.push(Math.min(cols, left));
  // a last row of one looks orphaned: take one from the row before
  if (counts.length > 1 && counts[counts.length - 1] === 1) { counts[counts.length - 2]--; counts[counts.length - 1]++; }
  return rowsOf(counts);
}

/** The digicam date, as the LED stamp prints it: 12 24 '26. */
export function stampText(d: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${p(d.getMonth() + 1)} ${p(d.getDate())} '${String(d.getFullYear()).slice(2)}`;
}

// ---------------------------------------------------------------- drawing

type Img = CanvasImageSource & { width: number; height: number };

const SERIF = '"Instrument Serif", "Iowan Old Style", Georgia, serif';
const COND = '"Barlow Condensed", "Arial Narrow", sans-serif';
const AMBER = "#FF9A3C", INK = "#13100E", PAPER = "#EAE3DC";

function cover(ctx: CanvasRenderingContext2D, img: Img, x: number, y: number, w: number, h: number) {
  const s = Math.max(w / img.width, h / img.height), sw = w / s, sh = h / s;
  const ay = img.height > img.width ? 0.35 : 0.5; // upright photos keep their upper part
  ctx.drawImage(img, (img.width - sw) / 2, (img.height - sh) * ay, sw, sh, x, y, w, h);
}
function label(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, k: number) {
  ctx.font = `600 ${22 * k}px ${COND}`;
  const w = ctx.measureText(text).width + 28 * k, h = 40 * k;
  ctx.fillStyle = "rgba(19,16,14,.72)";
  ctx.beginPath(); ctx.roundRect(x, y, w, h, h / 2); ctx.fill();
  ctx.fillStyle = PAPER; ctx.textBaseline = "middle"; ctx.fillText(text, x + 14 * k, y + h / 2 + 1 * k);
}
function ledStamp(ctx: CanvasRenderingContext2D, text: string, right: number, bottom: number, k: number) {
  ctx.save();
  ctx.font = `700 ${30 * k}px "Courier New", monospace`;
  ctx.textAlign = "right"; ctx.textBaseline = "alphabetic";
  ctx.shadowColor = "rgba(255,120,30,.9)"; ctx.shadowBlur = 10 * k;
  ctx.fillStyle = "#FF8A2A"; ctx.fillText(text, right, bottom);
  ctx.restore();
}
function footer(ctx: CanvasRenderingContext2D, W: number, y: number, k: number, look: string) {
  ctx.textBaseline = "middle";
  ctx.fillStyle = PAPER; ctx.font = `600 ${26 * k}px ${COND}`;
  ctx.fillText("MADE WITH KINORA", 48 * k, y);
  ctx.textAlign = "right"; ctx.fillStyle = AMBER; ctx.font = `${34 * k}px ${SERIF}`;
  ctx.fillText(look, W - 48 * k, y);
  ctx.textAlign = "left";
}

export interface ComposeOptions {
  /** The look it's made in, and its display name for labels. */
  lookId: string;
  lookName: string;
  /** Recipe code for the look, when it has one. */
  code?: string | null;
  caption?: string;
  date?: Date;
  /** Card previews: colour only, so draw the digicam date here. */
  preview?: boolean;
}

/**
 * Lay out developed photos. `photos` are the photos in the look; `originals` the
 * same photos untouched (before/after and the recipe card). `scale` draws a
 * smaller copy for card previews.
 */
export async function composeTemplate(t: Template, photos: Img[], originals: Img[], o: ComposeOptions, scale = 1): Promise<HTMLCanvasElement> {
  if (t.layout === "recipe") return recipeLayout(t, photos[0], originals[0], o, scale);
  const W = Math.round(t.size.w * scale), H = Math.round(t.size.h * scale), k = scale;
  const c = document.createElement("canvas"); c.width = W; c.height = H;
  const ctx = c.getContext("2d")!;
  ctx.imageSmoothingQuality = "high";

  if (t.layout === "beforeAfter") {
    ctx.fillStyle = INK; ctx.fillRect(0, 0, W, H);
    const m = 36 * k, fh = 110 * k, ph = (H - fh - m * 3) / 2;
    cover(ctx, originals[0], m, m, W - 2 * m, ph);
    cover(ctx, photos[0], m, m * 2 + ph, W - 2 * m, ph);
    label(ctx, "BEFORE", m + 24 * k, m + 24 * k, k);
    label(ctx, o.lookName.toUpperCase(), m + 24 * k, m * 2 + ph + 24 * k, k);
    footer(ctx, W, H - fh / 2 - 6 * k, k, o.lookName);
  } else if (t.layout === "dump") {
    ctx.fillStyle = "#0E0C0B"; ctx.fillRect(0, 0, W, H);
    const gap = 10 * k, cells = gridCells(photos.length, W, H, gap);
    cells.forEach((cell, i) => {
      cover(ctx, photos[i], cell.x, cell.y, cell.w, cell.h);
      if (o.preview && o.lookId === "body-pocket-ccd") ledStamp(ctx, stampText(o.date ?? new Date()), cell.x + cell.w - 22 * k, cell.y + cell.h - 22 * k, k * Math.min(1, cell.w / W * 1.6));
    });
  } else if (t.layout === "strip") {
    ctx.fillStyle = "#16110D"; ctx.fillRect(0, 0, W, H);
    const side = 120 * k, top = 70 * k, n = photos.length, gap = 26 * k;
    const fw = W - side * 2, fh = (H - top * 2 - gap * (n - 1)) / n;
    // sprocket holes down both edges
    ctx.fillStyle = "#E9E2D6";
    for (let y = 20 * k; y < H - 30 * k; y += 64 * k) {
      for (const x of [34 * k, W - 34 * k - 46 * k]) { ctx.beginPath(); ctx.roundRect(x, y, 46 * k, 34 * k, 6 * k); ctx.fill(); }
    }
    photos.forEach((p, i) => {
      const y = top + i * (fh + gap);
      cover(ctx, p, side, y, fw, fh);
      // edge print: frame number in the film-base amber
      ctx.fillStyle = "rgba(255,154,60,.85)"; ctx.font = `600 ${22 * k}px ${COND}`; ctx.textBaseline = "middle";
      ctx.save(); ctx.translate(side - 20 * k, y + fh / 2); ctx.rotate(-Math.PI / 2); ctx.textAlign = "center";
      ctx.fillText(`${i + 1}   ▸   ${i + 1}A`, 0, 0); ctx.restore();
    });
    ctx.save(); ctx.translate(W - side + 22 * k, H / 2); ctx.rotate(Math.PI / 2); ctx.textAlign = "center";
    ctx.fillStyle = "rgba(255,154,60,.85)"; ctx.font = `600 ${22 * k}px ${COND}`;
    ctx.fillText(`KINORA  ·  ${o.lookName.toUpperCase()}`, 0, 0); ctx.restore();
  } else if (t.layout === "instant") {
    // the print on a soft backdrop
    const g = ctx.createLinearGradient(0, 0, 0, H); g.addColorStop(0, "#2A2420"); g.addColorStop(1, "#15110E");
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    const pw = 820 * k, ph = 1040 * k, px = (W - pw) / 2, py = (H - ph) / 2 - 10 * k;
    ctx.save(); ctx.shadowColor = "rgba(0,0,0,.5)"; ctx.shadowBlur = 40 * k; ctx.shadowOffsetY = 14 * k;
    ctx.fillStyle = "#F3EFE6"; ctx.fillRect(px, py, pw, ph); ctx.restore();
    const m = 48 * k, img = pw - 2 * m;
    cover(ctx, photos[0], px + m, py + m, img, img);
    ctx.fillStyle = "#2B2622"; ctx.font = `italic ${48 * k}px ${SERIF}`; ctx.textAlign = "center"; ctx.textBaseline = "middle";
    const text = (o.caption ?? "").trim() || (o.date ?? new Date()).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
    ctx.fillText(text.length > 34 ? text.slice(0, 33) + "…" : text, W / 2, py + m + img + (ph - m - img) / 2);
    ctx.textAlign = "left";
  }
  return c;
}

async function recipeLayout(_t: Template, after: Img, before: Img, o: ComposeOptions, scale: number): Promise<HTMLCanvasElement> {
  const { drawRecipeCard, recipeFor } = await import("./recipe");
  const { DEFAULT_PARAMS } = await import("./pipeline");
  const url = (img: Img) => {
    const c = document.createElement("canvas"); c.width = img.width; c.height = img.height;
    c.getContext("2d")!.drawImage(img, 0, 0); return c.toDataURL("image/jpeg", 0.9);
  };
  const card = await drawRecipeCard(recipeFor(o.lookName, { ...DEFAULT_PARAMS, look: o.lookId }, "builtin"), url(before), url(after), "post", o.code);
  if (scale === 1) return card;
  const c = document.createElement("canvas"); c.width = Math.round(card.width * scale); c.height = Math.round(card.height * scale);
  c.getContext("2d")!.drawImage(card, 0, 0, c.width, c.height);
  return c;
}
