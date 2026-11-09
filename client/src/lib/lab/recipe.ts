/**
 * Recipe cards: a shareable picture of what's inside a look or an edit (the
 * film chain from Print Lab, the key grade moves, texture and skin) with a
 * before/after of a photo. Kinora's own names only, never a stock's brand name.
 * Drawn on a canvas in the app's colours, exported as PNG.
 */
import { DEFAULT_PARAMS, LOOKS, PRINT_NEGATIVES, PRINT_STOCKS, pickLook, printLabState, sectionOf, type LabParams } from "./pipeline";
import { gradeIsIdentity, type Grade } from "./grade";
import { textureState } from "./texture";
import { drawQr, qrEncode } from "../qr";
import { recipeLink } from "./recipecode";

export type Row = [label: string, value: string];
export interface Recipe {
  name: string;
  /** "Kinora · Cinema", "Your look · built on K-1 Kinora Print", ... */
  kicker: string;
  film: Row[];
  grade: Row[];
  texture: Row[];
  skin: Row[];
}

const pct = (v: number) => `${Math.round(v * 100)}%`;
const signed = (v: number, digits = 0, scale = 100) => { const n = v * scale; const s = n.toFixed(digits); return `${n > 0 ? "+" : n < 0 ? "−" : ""}${s.replace("-", "")}`; };
const near = (a: number | undefined, b: number | undefined, eps = 1e-3) => Math.abs((a ?? 0) - (b ?? 0)) < eps;

/** What a built-in look sets on its own (its preset and texture), so a recipe lists only the moves made on top of it. */
function baseline(look: string): LabParams {
  return { ...DEFAULT_PARAMS, ...pickLook(DEFAULT_PARAMS, look) } as LabParams;
}

function filmRows(p: LabParams): Row[] {
  const st = printLabState(p);
  const stock = LOOKS.find(l => l.id === p.look);
  if (!st) return [["Colour", stock ? `${stock.name}, no film stage` : "Digital colour"], ["Print", "None"]];
  const neg = st.reversal ? "Slide film, viewed directly" : PRINT_NEGATIVES.find(n => n.id === st.negative)?.name ?? "Kinora negative";
  const print = st.reversal ? "None" : PRINT_STOCKS.find(s => s.id === st.print)?.name ?? "Kinora print";
  const proc: string[] = [];
  if (st.push) proc.push(st.push > 0 ? `Push +${st.push}` : `Pull ${st.push}`.replace("-", "−"));
  if (st.bleach > 0.005) proc.push(`Bleach bypass ${pct(st.bleach)}`);
  if (st.flashNeg > 0.005) proc.push(`Neg flash ${pct(st.flashNeg)}`);
  if (st.flashPrint > 0.005) proc.push(`Print flash ${pct(st.flashPrint)}`);
  if (st.printDensity) proc.push(`Density ${signed(st.printDensity, 0, 1)} pts`);
  if (st.trims.some(t => t)) proc.push(`Lights ${["R", "G", "B"].map((c, i) => `${c}${signed(st.trims[i], 0, 1) || "0"}`).join(" ")}`);
  return [["Negative", neg], ["Print", print], ["Process", proc.length ? proc.join(" · ") : "Normal development"]];
}

const WHEELS = ["lift", "gamma", "gain"] as const;
function gradeRows(p: LabParams, base: LabParams): Row[] {
  const out: Row[] = [];
  if (!near(p.exposure, base.exposure)) out.push(["Exposure", `${signed(p.exposure, 2, 1)} EV`]);
  if (!near(p.lookStrength, base.lookStrength ?? 1)) out.push(["Look strength", pct(p.lookStrength)]);
  if (!near(p.boldness ?? 1.4, base.boldness ?? 1.4)) out.push(["Boldness", pct(p.boldness ?? 1.4)]);
  for (const [k, label] of [["contrast", "Contrast"], ["highlights", "Highlights"], ["shadows", "Shadows"], ["temperature", "Warmth"], ["tint", "Tint"], ["saturation", "Saturation"]] as const)
    if (!near(p[k], base[k])) out.push([label, signed(p[k])]);
  if (!near(p.filmBalance, base.filmBalance)) out.push(["Film white balance", pct(p.filmBalance ?? 0)]);
  if (!near(p.rolloff, base.rolloff)) out.push(["Highlight roll-off", signed(p.rolloff ?? 0)]);
  const g: Grade = p.grade ?? {};
  const same = JSON.stringify(p.grade ?? null) === JSON.stringify(base.grade ?? null);
  if (!same && !gradeIsIdentity(g)) {
    const wheels = WHEELS.filter(w => { const v = g[w]; return v && (Math.abs(v.x) > 1e-3 || Math.abs(v.y) > 1e-3 || Math.abs(v.m) > 1e-3); });
    if (wheels.length) out.push(["Colour wheels", wheels.map(w => w[0].toUpperCase() + w.slice(1)).join(", ")]);
    if (g.contrast) out.push(["Log contrast", signed(g.contrast)]);
    if (g.cdlSat !== undefined && !near(g.cdlSat, 1)) out.push(["Pre-film saturation", pct(g.cdlSat)]);
    if (g.whites || g.blacks) out.push(["Whites / blacks", `${signed(g.whites ?? 0)} / ${signed(g.blacks ?? 0)}`]);
    const hsl = Object.entries(g.hsl ?? {}).filter(([, a]) => a && (a.h || a.s || a.l)).map(([k]) => k);
    if (hsl.length) out.push(["HSL", hsl.join(", ")]);
    if (g.vibrance) out.push(["Vibrance", signed(g.vibrance)]);
    if (g.fade) out.push(["Fade", pct(g.fade)]);
    if (g.splitShadow || g.splitHighlight) out.push(["Split tone", `shadows ${Math.round(g.splitShadowHue ?? 0)}°, highlights ${Math.round(g.splitHighlightHue ?? 0)}°`]);
    if (g.curves && Object.values(g.curves).some(c => c && c.length)) out.push(["Curves", Object.entries(g.curves).filter(([, c]) => c && c.length).map(([k]) => ({ master: "master", r: "red", g: "green", b: "blue", hueSat: "hue/sat", hueHue: "hue/hue" } as Record<string, string>)[k] ?? k).join(", ")]);
  }
  return out.length ? out : [["Grade", "As designed, no changes"]];
}

const LEAK_KIND: Record<string, string> = { glow: "Glow", burn: "Edge burn", lip: "Canister lip" };
const MIST: Record<string, string> = { mist: "Mist", black: "Black Mist", glimmer: "Glimmer", bloom: "Bloom" };
function textureRows(p: LabParams): Row[] {
  if (p.textureBypass) return [["Texture", "Off"]];
  const t = textureState(p);
  const grain = t.grain > 0.005 ? `${t.gauge}mm · ${t.grainType === "crystal" ? "crystal" : "fine"} · ${pct(t.grain)}` : t.noise > 0.005 ? `Sensor noise ${pct(t.noise)}` : "None";
  const diffusion = t.mist > 0.005 ? `${MIST[t.mistType ?? "black"] ?? "Mist"} · ${pct(t.mist)}` : t.glow > 0.005 ? `Soft glow · ${pct(t.glow)}` : t.bloom > 0.005 ? `Bloom · ${pct(t.bloom)}` : "None";
  return [
    ["Grain", grain],
    ["Halation", t.halation > 0.005 ? pct(t.halation) : "None"],
    ["Light leak", t.leak > 0.005 ? `${LEAK_KIND[t.leakType] ?? "Glow"} · ${pct(t.leak)}` : "None"],
    ["Diffusion", diffusion],
  ];
}

function skinRows(p: LabParams): Row[] {
  const out: Row[] = [];
  if ((p.skinProtect ?? 0) > 0.005) out.push(["Protect", pct(p.skinProtect!)]);
  if ((p.skinDeep ?? 0) > 0.005) out.push(["Deep skin detail", pct(p.skinDeep!)]);
  if ((p.skinLine ?? 0) > 0.005) out.push(["Skin line", pct(p.skinLine!)]);
  if (Math.abs(p.skinWarmth ?? 0) > 0.005) out.push(["Warmth", p.skinWarmth! > 0 ? `${signed(p.skinWarmth!)} golden` : `${signed(p.skinWarmth!)} rosy`]);
  if ((p.skinAuto ?? 0) > 0.005) out.push(["Auto balance", pct(p.skinAuto!)]);
  const tone = [["skinBright", "bright"], ["skinSat", "sat"], ["skinTint", "tint"]] as const;
  const moved = tone.filter(([k]) => Math.abs(p[k] ?? 0) > 0.005).map(([k, l]) => `${l} ${signed(p[k]!)}`);
  if (moved.length) out.push(["Skin tones", moved.join(", ")]);
  return out.length ? out : [["Skin", "As the look renders it"]];
}

/** The recipe of a look or an edit. `kind`: a Kinora look, a saved look, or the photo being edited. */
export function recipeFor(name: string, params: LabParams, kind: "builtin" | "saved" | "edit"): Recipe {
  const p = kind === "builtin" ? baseline(params.look) : { ...DEFAULT_PARAMS, ...params } as LabParams;
  const stock = LOOKS.find(l => l.id === p.look);
  const base = kind === "builtin" ? p : baseline(p.look);
  const kicker = kind === "builtin"
    ? `Kinora · ${stock?.family ?? (stock ? sectionOf(stock) : "Look")}`
    : `${kind === "saved" ? "Saved look" : "This edit"}${stock && stock.name !== name ? ` · built on ${stock.name}` : ""}`;
  return { name, kicker, film: filmRows(p), grade: kind === "builtin" ? [["Grade", "As designed"]] : gradeRows(p, base), texture: textureRows(p), skin: skinRows(p) };
}

// ---------------------------------------------------------------- drawing

export type CardSize = "post" | "story";
export const CARD_SIZES: Record<CardSize, { w: number; h: number; label: string }> = {
  post: { w: 1080, h: 1350, label: "Post 4:5" },
  story: { w: 1080, h: 1920, label: "Story 9:16" },
};

// The app's light tokens (index.css): paper background, ink, muted, the deep green accent
const C = { paper: "#EDEBE6", card: "#F7F5F1", ink: "#131312", muted: "#65625B", line: "#D2CEC6", accent: "#1B4C40" };
const SANS = '"Space Grotesk", Inter, -apple-system, "Segoe UI", Roboto, sans-serif';
const MONO = '"JetBrains Mono", Menlo, Monaco, monospace';

async function fontsReady() {
  try {
    await Promise.all([`500 64px ${SANS}`, `400 24px ${SANS}`, `500 20px ${MONO}`].map(f => document.fonts.load(f)));
  } catch { /* system fonts */ }
}

function fit(ctx: CanvasRenderingContext2D, text: string, max: number): string {
  if (ctx.measureText(text).width <= max) return text;
  let t = text;
  while (t.length > 1 && ctx.measureText(t + "…").width > max) t = t.slice(0, -1);
  return t.trimEnd() + "…";
}
/** Wrap to at most `lines` lines, ellipsis on the last. */
function wrap(ctx: CanvasRenderingContext2D, text: string, max: number, lines: number): string[] {
  const words = text.split(" "), out: string[] = [];
  let cur = "";
  for (let i = 0; i < words.length; i++) {
    const next = cur ? `${cur} ${words[i]}` : words[i];
    if (ctx.measureText(next).width <= max || !cur) { cur = next; continue; }
    out.push(cur); cur = words[i];
    if (out.length === lines - 1) { cur = words.slice(i).join(" "); break; }
  }
  if (cur) out.push(cur);
  if (out.length > lines) out.length = lines;
  out[out.length - 1] = fit(ctx, out[out.length - 1], max);
  return out;
}
function rrect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}
function cover(ctx: CanvasRenderingContext2D, img: CanvasImageSource & { width: number; height: number }, x: number, y: number, w: number, h: number) {
  const s = Math.max(w / img.width, h / img.height), sw = w / s, sh = h / s;
  // upright photos keep their upper part (where faces usually are)
  const ay = img.height > img.width ? 0.3 : 0.5;
  ctx.drawImage(img, (img.width - sw) / 2, (img.height - sh) * ay, sw, sh, x, y, w, h);
}
function tracked(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, spacing: number, align: "left" | "right" = "left") {
  const chars = [...text]; const width = chars.reduce((s, c) => s + ctx.measureText(c).width + spacing, -spacing);
  let cx = align === "right" ? x - width : x;
  for (const c of chars) { ctx.fillText(c, cx, y); cx += ctx.measureText(c).width + spacing; }
}

const loadImage = (url: string) => new Promise<HTMLImageElement>((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });

/**
 * Draw the card; `before`/`after` are image URLs of the same photo without and with the look.
 * With a recipe `code`, the footer carries the code and a QR code of its /r/ link.
 */
export async function drawRecipeCard(r: Recipe, before: string, after: string, size: CardSize, code?: string | null): Promise<HTMLCanvasElement> {
  await fontsReady();
  const { w: W, h: H } = CARD_SIZES[size];
  const story = size === "story";
  const c = document.createElement("canvas"); c.width = W; c.height = H;
  const ctx = c.getContext("2d")!;
  const M = 64, IW = W - 2 * M;
  ctx.fillStyle = C.paper; ctx.fillRect(0, 0, W, H);
  ctx.textBaseline = "alphabetic";

  // header: wordmark and kind
  let y = M + 22;
  ctx.fillStyle = C.ink; ctx.font = `500 22px ${MONO}`; tracked(ctx, "KINORA", M, y, 7);
  ctx.fillStyle = C.muted; ctx.font = `400 20px ${MONO}`; tracked(ctx, "RECIPE", W - M, y, 5, "right");

  // title
  y += story ? 118 : 92;
  ctx.fillStyle = C.ink; ctx.font = `500 ${story ? 76 : 64}px ${SANS}`;
  const title = wrap(ctx, r.name, IW, 2);
  title.forEach((t, i) => ctx.fillText(t, M - 3, y + i * (story ? 82 : 70)));
  y += (title.length - 1) * (story ? 82 : 70) + (story ? 50 : 44);
  ctx.fillStyle = C.muted; ctx.font = `400 ${story ? 28 : 25}px ${SANS}`; ctx.fillText(fit(ctx, r.kicker, IW), M, y);

  // before / after
  y += story ? 40 : 30;
  // the picture takes whatever the recipe below leaves free
  const rowH = story ? 46 : 38, headH = story ? 58 : 50, secGap = story ? 30 : 20;
  const gradeMax = story ? 7 : 5, skinMax = story ? 5 : 3;
  const secH = (rows: Row[], limit: number) => headH + Math.min(rows.length, limit) * rowH + secGap;
  const below = Math.max(secH(r.film, 3) + secH(r.texture, 4), secH(r.grade, gradeMax) + secH(r.skin, skinMax)) - secGap;
  const qrSide = code ? (story ? 216 : 176) : 0;
  const footH = code ? qrSide + 28 : 44;
  const maxY = H - M - footH - (story ? 26 : 12);
  const imgGap = story ? 64 : 48;
  const ih = Math.max(story ? 640 : 360, maxY - below - imgGap - y - (story ? 24 : 12));
  const [bi, ai] = await Promise.all([loadImage(before), loadImage(after)]);
  ctx.save(); rrect(ctx, M, y, IW, ih, 28); ctx.clip();
  ctx.fillStyle = "#141416"; ctx.fillRect(M, y, IW, ih);
  ctx.save(); ctx.beginPath(); ctx.rect(M, y, IW / 2, ih); ctx.clip(); cover(ctx, bi, M, y, IW, ih); ctx.restore();
  ctx.save(); ctx.beginPath(); ctx.rect(M + IW / 2, y, IW / 2, ih); ctx.clip(); cover(ctx, ai, M, y, IW, ih); ctx.restore();
  ctx.fillStyle = "rgba(255,255,255,.95)"; ctx.fillRect(M + IW / 2 - 1.5, y, 3, ih);
  const tag = (t: string, x: number, right: boolean) => {
    ctx.font = `500 18px ${MONO}`; const tw = [...t].reduce((s, ch) => s + ctx.measureText(ch).width + 3, -3) + 32;
    const tx = right ? x - tw : x;
    ctx.fillStyle = "rgba(14,14,16,.62)"; rrect(ctx, tx, y + ih - 62, tw, 40, 20); ctx.fill();
    ctx.fillStyle = "#fff"; tracked(ctx, t, tx + 16, y + ih - 36, 3);
  };
  tag("BEFORE", M + 20, false); tag("AFTER", M + IW - 20, true);
  ctx.restore();
  y += ih + imgGap;

  // what's inside: two columns of sections
  const gap = 40, cw = (IW - gap) / 2;
  const section = (title: string, rows: Row[], x: number, y0: number, limit: number) => {
    let yy = y0;
    ctx.fillStyle = C.accent; ctx.font = `500 17px ${MONO}`; tracked(ctx, title.toUpperCase(), x, yy + 17, 4);
    ctx.fillStyle = C.line; ctx.fillRect(x, yy + 30, cw, 2);
    yy += headH;
    const shown = rows.slice(0, limit);
    if (rows.length > limit) shown[limit - 1] = ["", `+ ${rows.length - limit + 1} more in the .kinora file`];
    for (const [label, value] of shown) {
      if (yy + rowH > maxY) break;
      ctx.font = `400 ${story ? 23 : 20}px ${SANS}`; ctx.fillStyle = C.muted;
      const lw = label ? Math.min(ctx.measureText(label).width, cw * 0.45) : 0;
      if (label) ctx.fillText(fit(ctx, label, cw * 0.45), x, yy);
      ctx.font = `500 ${story ? 23 : 20}px ${SANS}`; ctx.fillStyle = C.ink; ctx.textAlign = "right";
      ctx.fillText(fit(ctx, value, cw - lw - 18), x + cw, yy);
      ctx.textAlign = "left";
      yy += rowH;
    }
    return yy + secGap;
  };
  const colA = section("Texture", r.texture, M, section("Film", r.film, M, y, 3), 4);
  const colB = section("Skin", r.skin, M + cw + gap, section("Grade", r.grade, M + cw + gap, y, gradeMax), skinMax);
  void colA; void colB;

  // footer
  if (!code) {
    ctx.fillStyle = C.line; ctx.fillRect(M, H - M - 44, IW, 2);
    ctx.fillStyle = C.ink; ctx.font = `500 21px ${SANS}`; ctx.fillText("Made in Kinora", M, H - M);
    ctx.fillStyle = C.muted; ctx.font = `400 18px ${MONO}`; tracked(ctx, "FILM · PRINT · TEXTURE", W - M, H - M, 3, "right");
    return c;
  }
  // with a recipe code: the code to type or paste, and a QR code that opens the look in Kinora
  const top = H - M - qrSide;
  ctx.fillStyle = C.line; ctx.fillRect(M, top - 26, IW, 2);
  drawQr(ctx, qrEncode(recipeLink(code)), W - M - qrSide, top, qrSide, C.ink, "#FFFFFF");
  const tw = IW - qrSide - 32;
  ctx.fillStyle = C.accent; ctx.font = `500 17px ${MONO}`; tracked(ctx, "RECIPE CODE · レシピコード", M, top + 22, 3);
  ctx.fillStyle = C.ink; ctx.font = `500 ${story ? 30 : 27}px ${MONO}`;
  ctx.fillText(fit(ctx, code, tw), M, top + (story ? 72 : 66));
  ctx.fillStyle = C.muted; ctx.font = `400 ${story ? 22 : 19}px ${SANS}`;
  const hint = wrap(ctx, "Scan with your phone, or paste the code in Kinora: Develop → Looks → Paste recipe code.", tw, 3);
  hint.forEach((t, i) => ctx.fillText(t, M, top + (story ? 116 : 104) + i * (story ? 30 : 26)));
  ctx.fillStyle = C.ink; ctx.font = `500 21px ${SANS}`; ctx.fillText("Made in Kinora", M, H - M);
  return c;
}

export async function recipeCardPng(r: Recipe, before: string, after: string, size: CardSize, code?: string | null): Promise<Blob> {
  const c = await drawRecipeCard(r, before, after, size, code);
  return new Promise((res, rej) => c.toBlob(b => (b ? res(b) : rej(new Error("The card couldn't be drawn."))), "image/png"));
}
export const recipeFileName = (slugName: string, size: CardSize) => `${slugName}_recipe_${CARD_SIZES[size].w}x${CARD_SIZES[size].h}.png`;
