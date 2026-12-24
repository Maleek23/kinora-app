import { useEffect, useMemo, useState } from "react";
import { Link } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { BarChart3, Camera, Check, ChevronRight, Columns2, Download, Film, Plus, RefreshCw, SlidersHorizontal, Wand2, Zap } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { rollsApi, homeRollCards, type HomeRollCard } from "@/lib/rolls";
import { gallery, library, useLibraryRevision, type GalleryItem } from "@/lib/lab/gallery";
import { lastEdit, ago, type LastEdit } from "@/lib/lab/recent";
import { DEFAULT_PARAMS, LOOKS } from "@/lib/lab/pipeline";
import { decodeTo } from "@/lib/lab/pairs";
import { lookedBefore, exportedBefore } from "@/lib/onboarding";
import { readFirstRun, FIRSTRUN_EVENT } from "@/lib/firstrun";
import { tours, useAutoTour } from "@/components/motion/Tour";
import { useFlag } from "@/lib/flags";
import { prefs as lookPrefs } from "@/lib/lab/looklib";
import { LIBRARY } from "@/pages/info/landing-data";
import { TIER_CONFIG, normalizeTier } from "@shared/tiers";
import { lookCode, lookTitle } from "@/pages/lab/develop/film";
import { useLookThumbs, type SourcePixels } from "@/pages/lab/develop/thumbs";
import { SAMPLES, useRender, useSample, type SampleKey } from "@/pages/onboarding/samples";
import { TEMPLATES } from "@/lib/lab/templates";
import { TemplateCard } from "@/pages/templates/Templates";

interface SavedLut { id: number; name: string; format: string; folder?: string | null; createdAt: string }

const nameOf = (id: string) => LOOKS.find((l) => l.id === id)?.name ?? id;
const dayIndex = (d = new Date()) => Math.floor(d.getTime() / 86_400_000);

/**
 * Home, Darkroom design (docs/design/prototype: Home). The same layout on every
 * screen: one column on phones, two from 900px. Works signed in or out; every
 * picture is a render from Kinora's engine (your photos in their own looks, the
 * look of the day on a sample original). Photos stay on this device.
 */
export default function DarkroomHome() {
  const { user } = useAuth();
  const [photos, setPhotos] = useState<GalleryItem[] | null>(null);
  useAutoTour("home", photos !== null);
  // Me → Replay tips lands here with ?tour=1
  useEffect(() => {
    if (!new URLSearchParams(window.location.search).has("tour")) return;
    history.replaceState(history.state, "", window.location.pathname);
    const t = setTimeout(() => tours.start("home"), 700);
    return () => clearTimeout(t);
  }, []);
  const [lookCount, setLookCount] = useState(0);
  const [last] = useState<LastEdit | null>(() => lastEdit.get());
  const [fr, setFr] = useState(readFirstRun);
  const rev = useLibraryRevision();
  useEffect(() => {
    gallery.list().then(setPhotos).catch(() => setPhotos([]));
    library.list().then((l) => setLookCount(l.length)).catch(() => {});
    const on = () => setFr(readFirstRun());
    window.addEventListener(FIRSTRUN_EVENT, on);
    return () => window.removeEventListener(FIRSTRUN_EVENT, on);
  }, [rev]);
  useEffect(() => { document.title = "Kinora — home"; return () => { document.title = "Kinora"; }; }, []);

  const guess = useFlag("guess");
  const images = useMemo(() => (photos ?? []).filter((p) => p.blob.type.startsWith("image/")), [photos]);
  const cont = useMemo(() => (photos && last ? photos.find((p) => p.id === last.id) ?? null : null), [photos, last]);
  const latest = images[0] ?? null;
  const target = cont ?? latest;

  return (
    <div className="dh" data-testid="home">
      {user && <RollCards />}
      <div className="dh-top">
        {cont && last ? <ContinueCard item={cont} last={last} /> : <StartCard loading={photos === null} hasPhotos={!!photos?.length} />}
        <FirstRoll photos={photos ?? []} vibe={fr.vibe} lookCount={lookCount} tryOn={target?.id ?? null} />
      </div>

      <section className="dh-sec" aria-labelledby="dh-templates" data-testid="home-templates">
        <div className="dh-sec-h">
          <h2 id="dh-templates" className="dk-eyebrow-c">Templates</h2>
          <Link href="/templates" className="dh-more">All templates</Link>
        </div>
        <div className="dh-tpl">{TEMPLATES.map(t => <TemplateCard key={t.id} t={t} compact />)}</div>
      </section>

      <nav className="dh-actions" aria-label="Quick actions">
        <Action href="/lab" icon={SlidersHorizontal} title="Edit a photo" sub="From your Library or files" testId="home-open-lab" />
        <Action href="/lab?camera=1" icon={Camera} title="Shoot" sub="Camera with a look live" testId="home-open-shoot" />
        <Action href="/studio" icon={Wand2} title="Make a look" sub="Look Lab, from a reference" testId="home-open-studio" />
        <Action href="/looks/compare" icon={Columns2} title="Compare looks" sub="Up to six, on your photos" testId="home-open-compare" />
      </nav>

      {guess && <GuessCard />}
      <Link href="/community" className="dh-guess dk-glass" data-testid="home-community">
        <span className="dh-guess-lcd"><i>LIVE</i><b>FEED</b></span>
        <span className="min-w-0"><b>Community</b><small>Edits people shared, each with its look. Tap one to use it on your photo.</small></span>
        <ChevronRight className="dk-chev" aria-hidden />
      </Link>

      <div className="dh-two">
        <LookOfTheDay tryOn={target?.id ?? null} />
        <Recent photos={photos} lookCount={lookCount} />
      </div>

      <section className="dh-sec" aria-labelledby="dh-tools">
        <div className="dh-sec-h"><h2 id="dh-tools" className="dk-eyebrow-c">Look Lab and LUT tools</h2></div>
        <div className="dh-tools">
          <Action href="/studio" icon={Wand2} title="Look Lab" sub="Match a look from references" />
          <Action href="/convert" icon={RefreshCw} title="Convert a LUT" sub="Re-save as a clean .cube" />
          <Action href="/analyze" icon={BarChart3} title="Check a LUT" sub="Find banding and clipping" />
          <Action href="/optimize" icon={Zap} title="Repair a LUT" sub="Smooth and fix bad points" />
        </div>
      </section>

      {user && <SavedLuts />}
      <Account />
    </div>
  );
}

/** Shared rolls that need you: one that developed (not opened yet), or one you joined and haven't shot on. */
function RollCards() {
  const [cards, setCards] = useState<HomeRollCard[]>([]);
  useEffect(() => {
    let alive = true;
    rollsApi.list().then((d) => alive && setCards(homeRollCards(d.rolls, Date.now(), 3, d.invites ?? []))).catch(() => {});
    return () => { alive = false; };
  }, []);
  if (!cards.length) return null;
  return (
    <section className="flex flex-col gap-2" aria-label="Shared rolls" data-testid="home-rolls">
      {cards.map((c) => (
        <Link key={`${c.kind}:${c.id}`} href={c.href} className={`dh-guess dk-glass ${c.kind === "developed" || c.kind === "invite" ? "ring-1 ring-amber-300/60" : ""}`} data-testid={`home-roll-${c.kind}`}>
          <span className="dh-guess-lcd"><i>{c.lcd[1]}</i><b>{c.lcd[0]}</b></span>
          <span className="min-w-0"><b>{c.title}</b><small>{c.sub}</small></span>
          <ChevronRight className="dk-chev" aria-hidden />
        </Link>
      ))}
    </section>
  );
}

function Action({ href, icon: Icon, title, sub, testId }: { href: string; icon: LucideIcon; title: string; sub: string; testId?: string }) {
  return (
    <Link href={href} className="dh-action dk-glass" data-testid={testId}>
      <span className="dk-ic-sq"><Icon /></span>
      <span className="min-w-0"><b>{title}</b><small>{sub}</small></span>
    </Link>
  );
}

/** A small copy of one of your photos, decoded once (photos only; nothing uploads). */
function usePhotoPixels(item: GalleryItem | null, edge = 360): SourcePixels | null {
  const [px, setPx] = useState<SourcePixels | null>(null);
  useEffect(() => {
    if (!item || !item.blob.type.startsWith("image/")) { setPx(null); return; }
    let alive = true;
    decodeTo(item.blob, { edge }).then((p) => alive && setPx(p)).catch(() => alive && setPx(null));
    return () => { alive = false; };
  }, [item?.id, edge]); // eslint-disable-line react-hooks/exhaustive-deps
  return px;
}

/** Your photo in its own look (colour only), rendered by the engine. */
function useOwnRender(item: GalleryItem | null, px: SourcePixels | null): string | undefined {
  const key = item ? `own:${item.id}:${JSON.stringify([item.params.look, item.params.lookStrength, item.params.exposure, item.custom?.title])}` : "";
  const jobs = useMemo(() => (item ? [{ key, params: { ...DEFAULT_PARAMS, ...item.params, grain: 0, halation: 0 }, custom: item.custom ?? null }] : []), [key]); // eslint-disable-line react-hooks/exhaustive-deps
  return useLookThumbs(px, jobs)[key];
}

function ContinueCard({ item, last }: { item: GalleryItem; last: LastEdit }) {
  const px = usePhotoPixels(item, 600);
  const url = useOwnRender(item, px);
  const look = nameOf(item.params.look);
  return (
    <Link href={`/lab?photo=${encodeURIComponent(item.id)}`} className="dh-hero dh-cont" data-testid="home-continue">
      <span className="dh-hero-img">{url ? <img src={url} alt="" /> : item.blob.type.startsWith("video/") ? <span className="dh-clip"><Film /> Clip</span> : <i className="kob-dev" />}</span>
      <span className="dh-hero-body dk-glass-hi">
        <span className="dk-eyebrow-c">Continue editing</span>
        <b className="dk-serif">Pick up where you left off</b>
        <span className="dh-hero-meta"><span className="dk-code">{lookCode(look)} {lookTitle(look)}</span><span>{item.name} · {ago(last.at)}</span></span>
        <span className="dk-btn-amber dh-hero-btn">Edit <ChevronRight /></span>
      </span>
    </Link>
  );
}

function StartCard({ loading, hasPhotos }: { loading: boolean; hasPhotos: boolean }) {
  const px = useSample(SAMPLES.dunes.src, 600);
  const url = useRender(px, "film-g200");
  return (
    <div className="dh-hero" data-testid="home-first">
      <span className="dh-hero-img">{url ? <img src={url} alt="Dunes at dusk in G-200 Golden" /> : <i className="kob-dev" />}</span>
      <span className="dh-hero-body dk-glass-hi">
        <span className="dk-eyebrow-c">Start here</span>
        <b className="dk-serif">{hasPhotos ? "Develop a photo" : "Edit your first photo"}</b>
        <span className="dh-hero-meta"><span>Pick a sample or your own, then try a film look modelled on real stocks. Nothing uploads.</span></span>
        <span className="dh-hero-row">
          <Link href="/lab" className="dk-btn-amber dh-hero-btn" data-testid="home-import"><Plus /> {loading ? "Open Develop" : hasPhotos ? "Open Develop" : "Edit your first photo"}</Link>
          <Link href="/lab?camera=1" className="dh-ghost"><Camera /> Shoot</Link>
        </span>
      </span>
    </div>
  );
}

/** "Your first roll": five firsts, ticked from what's on this device. */
function FirstRoll({ photos, vibe, lookCount, tryOn }: { photos: GalleryItem[]; vibe: string[]; lookCount: number; tryOn: string | null }) {
  const rollFrames = photos.filter((p) => p.rollId).length;
  const items: [string, boolean, string][] = [
    ["Pick your looks", vibe.length >= 3 || lookPrefs.get().favs.length >= 3, "/start?s=stepper&step=1"],
    ["Try a look on a photo", lookedBefore(), "/lab"],
    ["Shoot 3 frames on a roll", rollFrames >= 3, "/lab?camera=1"],
    ["Save a look of your own", lookCount > 0, "/lab"],
    ["Save your first photo", exportedBefore(), "/lab"],
  ];
  const n = items.filter((x) => x[1]).length;
  const pins = (vibe.length ? vibe : lookPrefs.get().favs.filter((k) => k.startsWith("k:")).map((k) => k.slice(2))).filter((id) => LOOKS.some((l) => l.id === id)).slice(0, 3);
  const [hidden, setHidden] = useState(() => { try { return localStorage.getItem("kinora.firstroll.hidden") === "1"; } catch { return false; } });
  if (hidden) return null;
  return (
    <section className="dh-first dk-glass" aria-labelledby="dh-first" data-testid="home-first-roll">
      <div className="dh-first-h">
        <div><p className="dk-eyebrow-c">Your first roll</p><h2 id="dh-first" className="dk-serif">{n === items.length ? "Roll complete" : `${n} of ${items.length} done`}</h2></div>
        <span className="dk-lcd"><i>FR</i><b>{String(n).padStart(2, "0")}</b><i>/{String(items.length).padStart(2, "0")}</i></span>
      </div>
      <ul className="dh-check">
        {items.map(([t, ok, href]) => (
          <li key={t} className={ok ? "is-ok" : ""}>
            <Link href={href}><span className="dh-cb">{ok && <Check />}</span>{t}</Link>
          </li>
        ))}
      </ul>
      {pins.length > 0 && (
        <div className="dh-pins">
          <span className="dk-flabel">Pinned looks</span>
          <div className="kob-chiprow">
            {pins.map((id) => (
              <Link key={id} href={tryOn ? `/lab?photo=${encodeURIComponent(tryOn)}&apply=${encodeURIComponent("k:" + id)}` : "/lab"} className="dk-chip">{nameOf(id)}</Link>
            ))}
          </div>
        </div>
      )}
      {n === items.length && (
        <button type="button" className="kob-link" onClick={() => { try { localStorage.setItem("kinora.firstroll.hidden", "1"); } catch { /* ok */ } setHidden(true); }}>Hide this</button>
      )}
    </section>
  );
}

const LOTD_SAMPLES: SampleKey[] = ["tallinn", "dunes", "closeup", "canal", "lamp", "drone", "trio", "bridge", "cellar"];

function LookOfTheDay({ tryOn }: { tryOn: string | null }) {
  const d = dayIndex();
  const pool = LIBRARY.filter((l) => LOOKS.some((x) => x.id === l.id));
  const [i, setI] = useState(((d % pool.length) + pool.length) % pool.length);
  const l = pool[i];
  const sample = LOTD_SAMPLES[(d + i) % LOTD_SAMPLES.length];
  const px = useSample(SAMPLES[sample].src, 600);
  const url = useRender(px, l.id);
  const href = tryOn ? `/lab?photo=${encodeURIComponent(tryOn)}&apply=${encodeURIComponent("k:" + l.id)}` : "/lab";
  return (
    <section className="dh-lotd dk-glass" aria-labelledby="dh-lotd" data-testid="home-lotd">
      <div className="dh-sec-h">
        <h2 id="dh-lotd" className="dk-eyebrow-c">Look of the day · {new Date().toLocaleDateString("en-GB", { day: "numeric", month: "short" })}</h2>
        <span className="flex gap-1">
          <button type="button" className="dk-reset" onClick={() => setI((i - 1 + pool.length) % pool.length)} aria-label="Previous look">‹</button>
          <button type="button" className="dk-reset" onClick={() => setI((i + 1) % pool.length)} aria-label="Next look">›</button>
        </span>
      </div>
      <span className="dh-lotd-img">{url ? <img src={url} alt={`${SAMPLES[sample].alt}, ${l.name}`} /> : <i className="kob-dev" />}<span className="dk-code">{l.name}</span></span>
      <div className="dh-lotd-f"><span className="dk-fine">{l.family}. Rendered by the engine, just now.</span><Link href={href} className="dk-btn-amber dh-small-btn">Try it</Link></div>
    </section>
  );
}

function Recent({ photos, lookCount }: { photos: GalleryItem[] | null; lookCount: number }) {
  const shown = (photos ?? []).slice(0, 8);
  return (
    <section className="dh-sec dh-recent" aria-labelledby="dh-recent">
      <div className="dh-sec-h">
        <h2 id="dh-recent" className="dk-eyebrow-c">Contact sheet · recent</h2>
        <Link href="/library" className="kob-link" style={{ padding: 0 }}>Library ({photos?.length ?? 0}) · My looks ({lookCount})</Link>
      </div>
      {photos === null ? <div className="dh-sheet" aria-busy="true">{[0, 1, 2, 3].map((k) => <i key={k} className="dh-frame kob-dev" />)}</div>
        : shown.length === 0 ? (
          <div className="dh-empty dk-glass" data-testid="home-empty">
            <p className="dk-serif">Your contact sheet is empty. Load a roll.</p>
            <p className="dk-fine">Import photos or shoot a roll. They develop here and stay on this device.</p>
            <span className="dh-hero-row"><Link href="/lab" className="dk-btn-amber dh-small-btn"><Plus /> Import photos</Link><Link href="/lab?camera=1" className="dh-ghost"><Camera /> Shoot a roll</Link></span>
          </div>
        ) : <div className="dh-sheet" data-testid="home-recent">{shown.map((p, k) => <Frame key={p.id} item={p} n={k + 1} />)}</div>}
    </section>
  );
}

function Frame({ item, n }: { item: GalleryItem; n: number }) {
  const px = usePhotoPixels(item, 240);
  const url = useOwnRender(item, px);
  const look = nameOf(item.params.look);
  return (
    <Link href={`/lab?photo=${encodeURIComponent(item.id)}`} className="dh-frame" aria-label={`${item.name}, ${look}`}>
      {url ? <img src={url} alt="" /> : item.blob.type.startsWith("video/") ? <span className="dh-clip"><Film /></span> : <i className="kob-dev" />}
      <em>{String(n).padStart(2, "0")} · {lookCode(look)}</em>
    </Link>
  );
}

function SavedLuts() {
  const { data, isLoading } = useQuery<SavedLut[]>({ queryKey: ["/api/presets"] });
  const list = Array.isArray(data) ? data : [];
  return (
    <section className="dh-sec" aria-labelledby="dh-saved">
      <div className="dh-sec-h"><h2 id="dh-saved" className="dk-eyebrow-c">Saved LUTs · {list.length}</h2></div>
      {isLoading ? null : list.length === 0 ? (
        <p className="dk-fine" data-testid="home-saved-empty">No LUTs on the shelf yet. Build one in <Link href="/studio" className="underline">Look Lab</Link> and it lands here.</p>
      ) : (
        <div className="dk-list dk-glass" data-testid="home-saved-list">
          {list.slice(0, 8).map((p) => (
            <a key={p.id} href={`/api/presets/${p.id}/download`} className="dk-row">
              <span className="dk-ic-sq"><Download /></span>
              <span className="min-w-0"><b>{p.name}</b><small>.{p.format}{p.folder ? ` · ${p.folder}` : ""} · {new Date(p.createdAt).toLocaleDateString("en-GB", { day: "2-digit", month: "short" })}</small></span>
            </a>
          ))}
        </div>
      )}
    </section>
  );
}

function Account() {
  const { user } = useAuth();
  const tier = normalizeTier(user?.tier);
  const used = (user as { conversionsThisMonth?: number } | null)?.conversionsThisMonth ?? 0;
  return (
    <p className="dk-fine dh-account" data-testid="home-usage">
      {user ? <>{TIER_CONFIG[tier].displayName} plan{tier === "free" ? ` · ${used} of 3 Look Lab looks this month` : ""} · </> : <>Not signed in · <Link href="/auth" className="underline">Log in</Link> · </>}
      <Link href="/upgrade" className="underline" data-web-purchase>Plans</Link> · <Link href="/welcome" className="underline" data-testid="home-welcome">How Kinora works</Link>
    </p>
  );
}

/** Guess the stock: today's five (behind the "guess" flag). */
function GuessCard() {
  const [done, score] = (() => {
    try {
      const s = JSON.parse(localStorage.getItem("kinora.guess.v1") || "null");
      const d = new Date(), p = (n: number) => String(n).padStart(2, "0");
      const today = `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
      return s?.date === today && s.answers?.length >= 5 ? [true, s.answers.filter((a: { ok: boolean }) => a.ok).length] : [false, 0];
    } catch { return [false, 0]; }
  })();
  return (
    <Link href="/play" className="dh-guess dk-glass" data-testid="home-guess">
      <span className="dh-guess-lcd"><i>{done ? "SCORE" : "TODAY"}</i><b>{done ? `${score}/5` : "05"}</b></span>
      <span className="min-w-0"><b>Guess the stock</b><small>{done ? "Done for today. See your score card and streak." : "Five real renders. Name the look in ten seconds."}</small></span>
      <ChevronRight className="dk-chev" aria-hidden />
    </Link>
  );
}
