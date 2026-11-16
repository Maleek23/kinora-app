import { useEffect, useMemo, useState } from "react";
import { Link } from "wouter";
import { ChevronRight, Download, FolderOpen, Layers, RefreshCw, BarChart3, Wand2, Zap, Columns2, Plus } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { gallery, type GalleryItem } from "@/lib/lab/gallery";
import { useAuth } from "@/hooks/use-auth";

/** How many recent photos the Library shows before "All photos". */
const RECENT = 18;

/**
 * Library (tab): what's yours. Photos on this device (Develop's gallery),
 * your looks and Look Lab, exports and the LUT tools. Photos never leave the
 * device; the grid reads them from local storage.
 */
export default function LibraryHub() {
  const { user } = useAuth();
  const [photos, setPhotos] = useState<GalleryItem[] | null>(null);

  useEffect(() => {
    let alive = true;
    gallery.list().then((l) => alive && setPhotos(l)).catch(() => alive && setPhotos([]));
    return () => { alive = false; };
  }, []);

  const shown = useMemo(() => (photos ?? []).filter((p) => p.blob.type.startsWith("image/")).slice(0, RECENT), [photos]);
  const urls = useMemo(() => shown.map((p) => URL.createObjectURL(p.blob)), [shown]);
  useEffect(() => () => urls.forEach((u) => URL.revokeObjectURL(u)), [urls]);

  return (
    <div className="dk-hub" data-testid="library-hub">
      <section aria-labelledby="lib-photos">
        <div className="dk-section-h">
          <h2 id="lib-photos" className="dk-eyebrow-c">Photos · on this device</h2>
          {photos && photos.length > 0 && (
            <Link href="/lab" className="dk-fine underline" data-testid="library-all-photos">All photos ({photos.length})</Link>
          )}
        </div>
        {photos === null ? (
          <div className="dk-grid-photos" aria-busy="true">
            {Array.from({ length: 6 }, (_, i) => <span key={i} style={{ aspectRatio: "1", background: "var(--dk-latent)", opacity: 0.4 }} />)}
          </div>
        ) : shown.length ? (
          <div className="dk-grid-photos">
            {shown.map((p, i) => (
              <Link key={p.id} href={`/lab?photo=${encodeURIComponent(p.id)}`} aria-label={`Develop ${p.name}`} data-testid="library-photo">
                <img src={urls[i]} alt="" loading="lazy" decoding="async" />
              </Link>
            ))}
          </div>
        ) : (
          <div className="dk-empty dk-glass">
            <p className="dk-serif" style={{ fontSize: 24, lineHeight: 1.1 }}>No photos yet</p>
            <p className="dk-fine">Import a photo or shoot one, and it lands here. Nothing uploads.</p>
            <Link href="/lab" className="dk-btn-amber" data-testid="library-import"><Plus className="h-4 w-4" aria-hidden /> Import a photo</Link>
          </div>
        )}
      </section>

      <Group id="lib-looks" title="Looks" rows={[
        { href: "/looks", icon: Layers, title: "Your looks", sub: "Saved looks, favourites and imported .cube files" },
        { href: "/studio", icon: Wand2, title: "Make a look", sub: user ? "Look Lab: build a look from reference photos" : "Look Lab: build a look from reference photos (sign in)" },
        { href: "/looks/compare", icon: Columns2, title: "Compare looks", sub: "Up to six looks side by side on your photos" },
      ]} />

      <Group id="lib-exports" title="Exports" rows={[
        { href: "/downloads", icon: Download, title: "Purchases & downloads", sub: "Packs you own, ready to download again" },
        { href: "/lab", icon: FolderOpen, title: "Export from Develop", sub: "Photos, video and LUTs for CapCut, Resolve and log cameras" },
      ]} />

      <Group id="lib-tools" title="LUT tools" rows={[
        { href: "/analyze", icon: BarChart3, title: "Check a LUT", sub: "Find banding and clipping" },
        { href: "/convert", icon: RefreshCw, title: "Convert a LUT", sub: "Re-save .cube, .3dl or .lut as a clean .cube" },
        { href: "/optimize", icon: Zap, title: "Repair a LUT", sub: "Smooth and fix bad points" },
      ]} />
    </div>
  );
}

interface Row { href: string; icon: LucideIcon; title: string; sub: string }

export function Group({ id, title, rows }: { id: string; title: string; rows: Row[] }) {
  return (
    <section aria-labelledby={id}>
      <div className="dk-section-h"><h2 id={id} className="dk-eyebrow-c">{title}</h2></div>
      <div className="dk-list dk-glass">
        {rows.map((r) => {
          const Icon = r.icon;
          return (
            <Link key={r.href + r.title} href={r.href} className="dk-row" data-testid={`row-${r.href.replace(/[^a-z]+/g, "-")}`}>
              <span className="dk-ic-sq"><Icon /></span>
              <span className="min-w-0"><b>{r.title}</b><small>{r.sub}</small></span>
              <ChevronRight className="dk-chev" aria-hidden />
            </Link>
          );
        })}
      </div>
    </section>
  );
}
