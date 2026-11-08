import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import { ArrowRight, BarChart3, Download, RefreshCw, Zap, Bookmark, Image as ImageIcon } from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { CREATE_CTA, NAV } from "@/components/layout/nav-items";
import { gallery, library, type GalleryItem } from "@/lib/lab/gallery";

interface DashboardStats {
  savedPresets: number;
}

interface SavedLut {
  id: number;
  name: string;
  format: string;
  folder?: string | null;
  createdAt: string;
}

/**
 * Signed-in Home, built around the creative loop: your recent photos, the
 * three ways to work (shoot or develop, Look Lab, your looks), then the LUTs
 * you've exported. Usage is one quiet line. Rendered inside the app shell.
 */
export default function HomeDesk() {
  const { user } = useAuth();

  const { data: stats } = useQuery<DashboardStats>({
    queryKey: ["/api/dashboard/stats"],
    enabled: !!user,
  });

  const { data: saved, isLoading: savedLoading } = useQuery<SavedLut[]>({
    queryKey: ["/api/presets"],
    enabled: !!user,
  });

  // Recent Lab photos and looks live on this device (IndexedDB)
  const [photos, setPhotos] = useState<GalleryItem[]>([]);
  const [lookCount, setLookCount] = useState(0);
  useEffect(() => {
    gallery.list().then(list => setPhotos(list.slice(0, 12))).catch(() => {});
    library.list().then(l => setLookCount(l.length)).catch(() => {});
  }, []);
  const urls = useMemo(() => new Map(photos.filter(p => p.blob.type.startsWith("image/")).map(p => [p.id, URL.createObjectURL(p.blob)])), [photos]);
  useEffect(() => () => urls.forEach(u => URL.revokeObjectURL(u)), [urls]);

  useEffect(() => {
    document.title = "Kinora — home";
    return () => {
      document.title = "Kinora";
    };
  }, []);

  if (!user) return null;

  const isPro = user.tier === "pro";
  const isFree = user.tier === "free";
  const generated = user.conversionsThisMonth || 0;
  const savedList = Array.isArray(saved) ? saved : [];
  const savedCount = stats?.savedPresets ?? savedList.length;
  const actions = [
    { href: NAV.develop.href, img: "/media/home/asakusa-k1.jpg", title: "Shoot or develop", body: "Run photos and video through Kinora's film looks, or open the camera.", testId: "home-open-lab" },
    { href: NAV.lookLab.href, img: "/media/home/r34-500t.jpg", title: NAV.lookLab.label, body: "Match a look: give Kinora reference photos, a clip or before/after shots and it learns how they're rendered.", testId: "home-open-studio" },
    { href: "/looks", img: "/media/home/toronto-p400.jpg", title: "Your looks", body: "Every look you've made, ready to apply or export to Resolve, Premiere, CapCut and more.", testId: "home-open-looks" },
  ];

  return (
    <div className="home2">
      <header className="home2-head">
        <p className="k-eyebrow">Kinora · your film lab</p>
        <h2 className="home2-title">What are we making today?</h2>
        <p className="home2-usage" data-testid="home-usage">
          {user.tier} plan · {generated}{isFree ? " of 3" : ""} looks this month · {user.previewsToday || 0} previews today · {savedCount} saved
          {isFree && <> · <Link href="/upgrade" className="auth-inline-link">Compare plans</Link></>}
          {" · "}<Link href="/welcome" className="auth-inline-link" data-testid="home-welcome">How Kinora works</Link>
        </p>
      </header>

      <nav className="home2-actions" aria-label="Start">
        {actions.map(a => (
          <Link key={a.title} href={a.href} className="home2-card" data-testid={a.testId}>
            <img src={a.img} alt="" loading="lazy" draggable={false} />
            <span className="home2-card-body">
              <b>{a.title} <ArrowRight className="h-4 w-4" aria-hidden /></b>
              <span>{a.body}</span>
            </span>
          </Link>
        ))}
      </nav>

      <section className="home2-section" aria-labelledby="home-recent">
        <div className="home2-section-head">
          <h3 id="home-recent">Recent photos</h3>
          <Link href="/looks" className="home2-link"><Bookmark className="h-4 w-4" aria-hidden /> My looks · {lookCount}</Link>
        </div>
        {photos.length === 0 ? (
          <Link href="/lab" className="home2-empty">
            <ImageIcon className="h-5 w-5" aria-hidden />
            <span>No photos yet. Import one or try the sample in Develop — they stay on this device.</span>
          </Link>
        ) : (
          <div className="home2-strip" data-testid="home-recent">
            {photos.map(p => (
              <Link key={p.id} href={`/lab?photo=${encodeURIComponent(p.id)}`} className="home2-thumb" aria-label={`Develop ${p.name}`}>
                {urls.get(p.id) ? <img src={urls.get(p.id)} alt="" draggable={false} /> : <span>Video</span>}
              </Link>
            ))}
          </div>
        )}
      </section>

      <section className="home2-section" aria-labelledby="home-tools">
        <div className="home2-section-head"><h3 id="home-tools">LUT tools</h3></div>
        <div className="home2-tools">
          <Link href={NAV.convert.href} className="home2-tool"><RefreshCw className="h-5 w-5" aria-hidden /><span><b>{NAV.convert.label}</b><span>{NAV.convert.hint}</span></span></Link>
          <Link href={isPro ? NAV.check.href : "/upgrade"} className="home2-tool"><BarChart3 className="h-5 w-5" aria-hidden /><span><b>{NAV.check.label}{isPro ? "" : " · Pro"}</b><span>{NAV.check.hint}</span></span></Link>
          <Link href={isPro ? NAV.repair.href : "/upgrade"} className="home2-tool"><Zap className="h-5 w-5" aria-hidden /><span><b>{NAV.repair.label}{isPro ? "" : " · Pro"}</b><span>{NAV.repair.hint}</span></span></Link>
        </div>
      </section>

      <section className="home2-section" aria-labelledby="home-saved">
        <div className="home2-section-head">
          <h3 id="home-saved">Saved LUTs · {savedCount}</h3>
        </div>
        {savedLoading ? (
          <p className="home2-note">Loading…</p>
        ) : savedList.length === 0 ? (
          <p className="home2-note" data-testid="home-saved-empty">
            No saved LUTs yet. Looks you export from Look Lab show up here.{" "}
            <Link href="/studio" className="auth-inline-link">{CREATE_CTA}</Link>
          </p>
        ) : (
          <div className="home2-list" data-testid="home-saved-list">
            {savedList.slice(0, 8).map((p) => (
              <a key={p.id} href={`/api/presets/${p.id}/download`} className="home2-row" data-testid={`home-saved-${p.id}`}>
                <span>
                  <b>{p.name}</b>
                  <span>
                    <span className="font-mono">.{p.format}</span>
                    {p.folder ? ` · ${p.folder}` : ""} ·{" "}
                    {new Date(p.createdAt).toLocaleDateString("en-GB", { day: "2-digit", month: "short" })}
                  </span>
                </span>
                <em><Download className="h-4 w-4" aria-hidden /> Download</em>
              </a>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
