import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import { ArrowRight, BarChart3, ChevronLeft, ChevronRight, Download, Film, RefreshCw, Wand2, Zap, Bookmark, Plus, Camera } from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { CREATE_CTA, NAV } from "@/components/layout/nav-items";
import { gallery, library, type GalleryItem } from "@/lib/lab/gallery";
import { lastEdit, ago, type LastEdit } from "@/lib/lab/recent";
import { LIBRARY } from "@/pages/info/landing-data";
import { DevelopIn, FrameSkeleton } from "@/components/motion/Film";
import { Tour, tourSeen } from "@/components/motion/Tour";
import { haptic, knock } from "@/lib/motion";
import { FirstRunChecklist } from "@/components/beta/FirstRunChecklist";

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

/** A page of the contact book: one Shoot roll, or the loose photos of one day. */
interface Sheet { key: string; title: string; sub: string; href: string; items: GalleryItem[] }

const DAY = 86400000;
const dayKey = (t: number) => { const d = new Date(t); return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`; };
function dayLabel(t: number): string {
  const start = new Date(); start.setHours(0, 0, 0, 0);
  if (t >= start.getTime()) return "Today";
  if (t >= start.getTime() - DAY) return "Yesterday";
  return new Date(t).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });
}

/** Rolls shot in Shoot first (newest first), then other photos grouped by day. */
function toSheets(items: GalleryItem[], max = 4): Sheet[] {
  const rolls = new Map<string, Sheet & { latest: number }>();
  const days = new Map<string, Sheet & { latest: number }>();
  for (const i of items) {
    if (i.diaryId) continue; // the clip diary has its own page in Develop
    if (i.rollId) {
      const r = rolls.get(i.rollId) ?? { key: "r" + i.rollId, title: i.rollName ?? "Roll", sub: "", href: `/lab?roll=${encodeURIComponent(i.rollId)}`, items: [], latest: 0 };
      r.items.push(i); r.latest = Math.max(r.latest, i.created); rolls.set(i.rollId, r);
    } else {
      const k = dayKey(i.created);
      const d = days.get(k) ?? { key: "d" + k, title: dayLabel(i.created), sub: "", href: "/lab", items: [], latest: 0 };
      d.items.push(i); d.latest = Math.max(d.latest, i.created); days.set(k, d);
    }
  }
  const all = [...rolls.values(), ...days.values()].sort((a, b) => b.latest - a.latest).slice(0, max);
  return all.map(s => ({ ...s, items: [...s.items].sort((a, b) => a.created - b.created), sub: `${s.items.length} frame${s.items.length === 1 ? "" : "s"}` }));
}

/** Days since 1 Jan 2026, so the look of the day changes at local midnight. */
const dayIndex = () => { const d = new Date(); return Math.floor((Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) - Date.UTC(2026, 0, 1)) / DAY); };

/**
 * Signed-in Home, a darkroom desk: pick up where you left off, the four things
 * people come to do, a look of the day to try, your rolls as contact sheets,
 * then the LUT tools and the LUTs you've exported. Rendered inside the app shell.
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

  // Photos, rolls and looks live on this device (IndexedDB)
  const [photos, setPhotos] = useState<GalleryItem[] | null>(null);
  const [lookCount, setLookCount] = useState(0);
  useEffect(() => {
    gallery.list().then(list => setPhotos(list)).catch(() => setPhotos([]));
    library.list().then(l => setLookCount(l.length)).catch(() => {});
  }, []);
  const sheets = useMemo(() => toSheets(photos ?? []), [photos]);
  const shown = useMemo(() => sheets.flatMap(s => s.items.slice(0, 12)), [sheets]);
  const [last, setLast] = useState<LastEdit | null>(null);
  useEffect(() => setLast(lastEdit.get()), []);
  const continueItem = useMemo(() => (photos && last ? photos.find(p => p.id === last.id) ?? null : null), [photos, last]);
  const latest = photos?.find(p => p.blob.type.startsWith("image/")) ?? null;
  const urls = useMemo(() => {
    const want = [...shown, ...(continueItem ? [continueItem] : [])];
    return new Map(want.filter(p => p.blob.type.startsWith("image/")).map(p => [p.id, URL.createObjectURL(p.blob)]));
  }, [shown, continueItem]);
  useEffect(() => () => urls.forEach(u => URL.revokeObjectURL(u)), [urls]);

  // First visit: the tour, once (Home's "Show me around" opens it again)
  const [tour, setTour] = useState(false);
  useEffect(() => { if (!tourSeen.get()) { const t = setTimeout(() => setTour(true), 700); return () => clearTimeout(t); } }, []);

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
  const target = continueItem ?? latest;
  const actions = [
    { href: NAV.develop.href, img: "/media/home/asakusa-k1.jpg", title: "Develop a photo", body: "Put your photos and clips through Kinora's film looks.", testId: "home-open-lab", pos: "15% 50%" },
    { href: NAV.shoot.href, img: "/media/home/r34-500t.jpg", title: "Shoot", body: "Open the camera with a look live, or load a roll.", testId: "home-open-shoot", pos: "55% 50%" },
    { href: "/looks/compare", img: "/media/home/toronto-p400.jpg", title: "Compare looks", body: "Up to six looks side by side on your photos.", testId: "home-open-compare", pos: "90% 50%" },
    { href: target ? `/lab?photo=${encodeURIComponent(target.id)}&recipe=1` : "/looks", img: "/media/landing/lib-film-p160-560.jpg", title: "Make a recipe card", body: target ? "What's inside your last edit, as a picture to share." : "What's inside a look, as a picture to share.", testId: "home-open-recipe", pos: "50% 40%" },
  ];

  return (
    <div className="home2 home-desk">
      <header className="home2-head">
        <p className="k-eyebrow">Kinora · your film lab</p>
        <h2 className="home2-title">What are we making today?</h2>
        <p className="home2-usage" data-testid="home-usage">
          {user.tier} plan · {generated}{isFree ? " of 3" : ""} looks this month · {user.previewsToday || 0} previews today · {savedCount} saved
          {isFree && <span data-web-purchase> · <Link href="/upgrade" className="auth-inline-link">Compare plans</Link></span>}
          {" · "}<Link href="/welcome" className="auth-inline-link" data-testid="home-welcome">How Kinora works</Link>
          {" · "}<button type="button" className="auth-inline-link home-tour-link" onClick={() => setTour(true)} data-testid="home-tour">Show me around</button>
        </p>
      </header>

      <div className="home-desk-top">
        {continueItem && last
          ? <ContinueCard item={continueItem} last={last} url={urls.get(continueItem.id)} />
          : <FirstRoll loading={photos === null} hasPhotos={!!photos?.length} />}
        <LookOfTheDay tryOn={latest?.id ?? null} />
      </div>

      <nav className="home2-actions home-quick" aria-label="Quick actions">
        {actions.map(a => (
          <Link key={a.title} href={a.href} className="home2-card" data-testid={a.testId}>
            <span className="k-grain home-quick-img"><img src={a.img} alt="" loading="lazy" draggable={false} style={{ objectPosition: a.pos }} /></span>
            <span className="home2-card-body">
              <b>{a.title} <ArrowRight className="h-4 w-4" aria-hidden /></b>
              <span>{a.body}</span>
            </span>
          </Link>
        ))}
      </nav>

      <FirstRunChecklist />

      <section className="home2-section" aria-labelledby="home-recent">
        <div className="home2-section-head">
          <h3 id="home-recent">Contact sheets</h3>
          <Link href="/looks" className="home2-link"><Bookmark className="h-4 w-4" aria-hidden /> My looks · {lookCount}</Link>
        </div>
        {photos === null ? (
          <div className="k-sheet" aria-busy="true" aria-label="Loading your photos">
            <div className="k-sheet-frames">{[1, 2, 3, 4, 5, 6].map(n => <FrameSkeleton key={n} edge={n} className="k-sheet-skel" />)}</div>
          </div>
        ) : sheets.length === 0 ? (
          <div className="k-empty" data-testid="home-empty">
            <span className="k-empty-art" aria-hidden>{[0, 1, 2, 3, 4].map(k => <i key={k} />)}</span>
            <div>
              <p className="k-empty-title">Your contact sheet is empty — load a roll.</p>
              <p className="k-empty-text">Import photos or shoot a roll. They develop here and stay on this device.</p>
              <div className="k-empty-actions">
                <Link href={NAV.develop.href} className="k-btn"><Plus className="h-4 w-4" aria-hidden /> Import photos</Link>
                <Link href={NAV.shoot.href} className="k-btn-line"><Camera className="h-4 w-4" aria-hidden /> Shoot a roll</Link>
              </div>
            </div>
          </div>
        ) : (
          <div className="k-sheets" data-testid="home-recent">
            {sheets.map(s => <ContactSheet key={s.key} sheet={s} urls={urls} />)}
          </div>
        )}
      </section>

      <section className="home2-section" aria-labelledby="home-tools">
        <div className="home2-section-head"><h3 id="home-tools">Look Lab and LUT tools</h3></div>
        <div className="home2-tools home-tools4">
          <Link href={NAV.lookLab.href} className="home2-tool" data-testid="home-open-studio"><Wand2 className="h-5 w-5" aria-hidden /><span><b>{NAV.lookLab.label}</b><span>{NAV.lookLab.hint}</span></span></Link>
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
          <div className="home2-list" aria-busy="true" aria-label="Loading saved LUTs"><span className="home2-row"><FrameSkeleton className="k-row-skel" /></span></div>
        ) : savedList.length === 0 ? (
          <p className="home2-note" data-testid="home-saved-empty">
            No LUTs on the shelf yet. Export a look from Develop or Look Lab and it lands here.{" "}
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

      <Tour open={tour} onClose={() => setTour(false)} />
    </div>
  );
}

function ContinueCard({ item, last, url }: { item: GalleryItem; last: LastEdit; url?: string }) {
  const [ready, setReady] = useState(false);
  return (
    <Link href={`/lab?photo=${encodeURIComponent(item.id)}`} className="home-continue" data-testid="home-continue">
      <DevelopIn trigger={ready || null} tone="paper" className="home-continue-img k-grain">
        {url ? <img src={url} alt="" draggable={false} onLoad={() => setReady(true)} /> : <span className="home-continue-video"><Film className="h-6 w-6" aria-hidden /> Clip</span>}
      </DevelopIn>
      <span className="home-continue-body">
        <span className="k-eyebrow">Continue where you left off</span>
        <b>{item.name}</b>
        <span>{last.look ? `${last.look} · ` : ""}edited {ago(last.at)}</span>
        <span className="k-btn home-continue-btn">Open in Develop <ArrowRight className="h-4 w-4" aria-hidden /></span>
      </span>
    </Link>
  );
}

function FirstRoll({ loading, hasPhotos }: { loading: boolean; hasPhotos: boolean }) {
  return (
    <div className="home-continue home-first" data-testid="home-first">
      <span className="home-continue-img home-first-art" aria-hidden>
        {loading ? <FrameSkeleton edge="1" /> : <span className="home-first-roll"><i /><i /><i /></span>}
      </span>
      <span className="home-continue-body">
        <span className="k-eyebrow">{hasPhotos ? "Back at the desk" : "Your first roll"}</span>
        <b>{hasPhotos ? "Pick up a photo and develop it." : "Load a photo and develop it through a film look."}</b>
        <span>Your photos stay on this device. Nothing uploads unless you export.</span>
        <span className="home-first-actions">
          <Link href={NAV.develop.href} className="k-btn"><Plus className="h-4 w-4" aria-hidden /> {hasPhotos ? "Open Develop" : "Import a photo"}</Link>
          <Link href={NAV.shoot.href} className="k-btn-line"><Camera className="h-4 w-4" aria-hidden /> Shoot</Link>
        </span>
      </span>
    </div>
  );
}

/** A real Kinora render a day, on a small dial you can turn (with detents) to see the others. */
function LookOfTheDay({ tryOn }: { tryOn: string | null }) {
  const today = ((dayIndex() % LIBRARY.length) + LIBRARY.length) % LIBRARY.length;
  const [i, setI] = useState(today);
  const [loaded, setLoaded] = useState<string | null>(null);
  const mark = useRef<HTMLSpanElement>(null);
  const l = LIBRARY[i];
  const turn = (d: number) => { setI(x => (x + d + LIBRARY.length) % LIBRARY.length); haptic("detent"); knock(mark.current); };
  const date = new Date().toLocaleDateString("en-GB", { day: "numeric", month: "short" });
  const href = tryOn ? `/lab?photo=${encodeURIComponent(tryOn)}&apply=${encodeURIComponent("k:" + l.id)}` : "/lab";
  return (
    <section className="home-lotd" aria-labelledby="home-lotd-title" data-testid="home-lotd"
      onKeyDown={e => { if (e.target instanceof HTMLElement && e.target.closest("[data-lotd-dial]")) { if (e.key === "ArrowRight") { e.preventDefault(); turn(1); } else if (e.key === "ArrowLeft") { e.preventDefault(); turn(-1); } } }}>
      <DevelopIn trigger={loaded === l.id ? l.id : null} className="home-lotd-img k-grain" probe="lotd">
        <picture>
          <source type="image/avif" srcSet={`/media/landing/lib-${l.id}-560.avif`} />
          <source type="image/webp" srcSet={`/media/landing/lib-${l.id}-560.webp`} />
          <img src={`/media/landing/lib-${l.id}-560.jpg`} alt={`A photo developed through ${l.name}`} draggable={false} onLoad={() => setLoaded(l.id)} />
        </picture>
      </DevelopIn>
      <div className="home-lotd-body">
        <p className="k-eyebrow">{i === today ? "Look of the day" : "From the library"}</p>
        <h3 id="home-lotd-title" className="home-lotd-title" aria-live="polite">{l.name}</h3>
        <p className="home-lotd-sub">{l.family}{i === today ? ` · ${date}` : ""}</p>
        <div className="home-lotd-dial" role="group" aria-label="Turn the look dial" data-lotd-dial>
          <button type="button" onClick={() => turn(-1)} aria-label="Previous look" data-testid="lotd-prev"><ChevronLeft className="h-4 w-4" aria-hidden /></button>
          <span className="home-lotd-ticks" aria-hidden>
            {LIBRARY.map((x, k) => <i key={x.id} className={k === i ? "on" : ""} />)}
            <span ref={mark} className="home-lotd-mark" />
          </span>
          <button type="button" onClick={() => turn(1)} aria-label="Next look" data-testid="lotd-next"><ChevronRight className="h-4 w-4" aria-hidden /></button>
        </div>
        <Link href={href} className="k-btn-line home-lotd-try" data-testid="lotd-try">{tryOn ? "Try it on your photo" : "Try it on a photo"} <ArrowRight className="h-4 w-4" aria-hidden /></Link>
      </div>
    </section>
  );
}

function ContactSheet({ sheet, urls }: { sheet: Sheet; urls: Map<string, string> }) {
  const extra = sheet.items.length - 12;
  return (
    <article className="k-sheet" aria-label={`${sheet.title}, ${sheet.sub}`}>
      <header className="k-sheet-head">
        <span><b>{sheet.title}</b> <span>{sheet.sub}</span></span>
        <Link href={sheet.href} className="k-sheet-open">{sheet.key.startsWith("r") ? "Open roll" : "Open in Develop"}</Link>
      </header>
      <div className="k-sheet-frames">
        {sheet.items.slice(0, 12).map((p, n) => <SheetFrame key={p.id} item={p} n={n + 1} url={urls.get(p.id)} />)}
        {extra > 0 && <Link href={sheet.href} className="k-sheet-more">+{extra}</Link>}
      </div>
      <p className="k-sheet-edge" aria-hidden>KINORA ▸ {sheet.title.toUpperCase()} ▸ {sheet.items.length}A</p>
    </article>
  );
}

function SheetFrame({ item, n, url }: { item: GalleryItem; n: number; url?: string }) {
  const [ready, setReady] = useState(false);
  return (
    <Link href={`/lab?photo=${encodeURIComponent(item.id)}`} className="k-sheet-frame" aria-label={`Develop ${item.name}`} data-ready={ready ? "1" : undefined} style={{ ["--i" as string]: n }}>
      {url ? <img src={url} alt="" draggable={false} loading="lazy" onLoad={() => setReady(true)} /> : <span className="k-sheet-clip"><Film className="h-4 w-4" aria-hidden /></span>}
      <span className="k-sheet-n" aria-hidden>{n}</span>
    </Link>
  );
}
