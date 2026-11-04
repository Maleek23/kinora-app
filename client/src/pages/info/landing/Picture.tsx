import { MEDIA } from "../landing-media";

/**
 * Responsive pictures for the landing page. Every file is a real Kinora
 * render (scripts/landing/render-media.mjs), encoded as AVIF and WebP at
 * several widths with a JPEG fallback; landing-media.ts holds the sizes.
 */
export type MediaName = keyof typeof MEDIA;
type Entry = { w: number; h: number; fmts: Partial<Record<"avif" | "webp" | "jpg", readonly number[]>> };

const BASE = "/media/landing/";
export const mediaEntry = (name: string): Entry | undefined => (MEDIA as Record<string, Entry>)[name];
export const mediaUrl = (name: string, fmt: "avif" | "webp" | "jpg", w: number) => `${BASE}${name}-${w}.${fmt}`;
const srcSet = (name: string, fmt: "avif" | "webp" | "jpg") =>
  (mediaEntry(name)?.fmts[fmt] ?? []).map(w => `${mediaUrl(name, fmt, w)} ${w}w`).join(", ");

/** The largest file of a picture, in the same format as the one the browser picked (for the loupe). */
export function largest(name: string, currentSrc = ""): string {
  const e = mediaEntry(name)!;
  const ext = currentSrc.split("?")[0].split(".").pop() as "avif" | "webp" | "jpg";
  const fmt = e.fmts[ext] ? ext : e.fmts.webp ? "webp" : "jpg";
  const ws = e.fmts[fmt]!;
  return mediaUrl(name, fmt, ws[ws.length - 1]);
}

/** A plain URL for one width (smallest file at least `w` wide), e.g. for the WebGL sources. */
export function sized(name: string, w: number, fmt: "avif" | "webp" | "jpg" = "webp"): string {
  const ws = mediaEntry(name)?.fmts[fmt] ?? [];
  const pick = ws.find(x => x >= w) ?? ws[ws.length - 1];
  return mediaUrl(name, fmt, pick);
}

export function Picture({
  name, alt, sizes, priority = false, className, imgClassName, style, art,
}: {
  name: MediaName | string;
  alt: string;
  sizes: string;
  priority?: boolean;
  className?: string;
  imgClassName?: string;
  style?: React.CSSProperties;
  /** Art direction: another picture for a media query (e.g. a portrait crop for phones). */
  art?: { name: string; media: string; sizes: string };
}) {
  const e = mediaEntry(name);
  if (!e) return null;
  const jpg = e.fmts.jpg ?? e.fmts.webp!;
  const fallbackFmt = e.fmts.jpg ? "jpg" : "webp";
  const mid = jpg[Math.min(1, jpg.length - 1)];
  const a = art && mediaEntry(art.name);
  return (
    <picture className={className}>
      {a && art && (["avif", "webp", "jpg"] as const).filter(f => a.fmts[f]).map(f => (
        <source key={"a" + f} media={art.media} type={`image/${f === "jpg" ? "jpeg" : f}`} srcSet={srcSet(art.name, f)} sizes={art.sizes} width={a.w} height={a.h} />
      ))}
      {e.fmts.avif && <source type="image/avif" srcSet={srcSet(name, "avif")} sizes={sizes} />}
      {e.fmts.webp && <source type="image/webp" srcSet={srcSet(name, "webp")} sizes={sizes} />}
      <img
        src={mediaUrl(name, fallbackFmt, mid)}
        srcSet={srcSet(name, fallbackFmt)}
        sizes={sizes}
        width={e.w}
        height={e.h}
        alt={alt}
        className={imgClassName}
        style={style}
        decoding="async"
        draggable={false}
        {...(priority ? { fetchpriority: "high" } : { loading: "lazy" as const })}
      />
    </picture>
  );
}
