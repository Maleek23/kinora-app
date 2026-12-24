import { useEffect, useMemo, useState } from "react";
import { Link, useLocation, useSearch } from "wouter";
import {
  Aperture, BarChart3, Check, Columns2, Copy, Download, FileImage, Eye, EyeOff, FolderInput, Lock, MoreHorizontal, Pencil, Plus, RefreshCw, Search, Shuffle, Star, Trash2, Upload, Wand2, X, Zap,
} from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { NAV } from "@/components/layout/nav-items";
import { canUseAnalyzer, canUseOptimizer, type TierType } from "@shared/tiers";
import { FILM_SECTIONS, seasonalLooks } from "@/pages/lab/SectionChips";
import { inSeason } from "@/lib/lab/styles";
import { DEFAULT_PARAMS, LOOKS, LOOKS_BY_SECTION, STYLES_BY_FAMILY, sectionOf, type CustomLut, type LabParams, type LookSection } from "@/lib/lab/pipeline";
import { gallery, library, lookContentHash, useLibraryRevision, type SavedLook } from "@/lib/lab/gallery";
import { readKinora, writeKinora } from "@/lib/lab/lookfile";
import { syncLooks, useLookSyncStatus } from "@/lib/lab/sync";
import { previewPhotoFor, type ComparePhoto } from "@/lib/lab/compare";
import { PackCards } from "@/components/shop/PackCards";
import { RecipeSheet } from "./RecipeSheet";
import { MoodShelves } from "./MoodShelves";
import { MOODS, moodById } from "@/lib/lab/moods";
import { lookCode, lookTitle } from "@/pages/lab/develop/film";
import { LOG_SPACES, RESOLVE_PROJECTS, lastLogSpace, lastResolveProject, managedHint, managedLabel, rememberLogSpace, rememberResolveProject, type ResolveProject } from "@/lib/lab/logexport";
import { track } from "@/lib/analytics";
import {
  allCategories, builtinParams, cubeFor, download, duplicateLook, haldFor, logCubeFor, lookKey, lutPack, prefs, previewPick, refreshPreviewSource, slug,
  useLookImageThumbs, useLookPrefs, type ExportableLook,
} from "@/lib/lab/looklib";

/**
 * Looks (/looks): every look in one place. Your saved looks (from Look Lab and
 * Develop) and Kinora's film looks, each shown as a real photo through the look.
 * Categorise, favourite, hide from Develop and Shoot, and export anywhere.
 * The LUT tools (convert, check, repair) live here too.
 */

interface Entry {
  key: string;
  kind: "saved" | "builtin";
  id: string;
  name: string;
  sub: string;
  section?: LookSection;
  family?: string;
  saved?: SavedLook;
  params: LabParams;
  custom?: CustomLut | null;
}

type Filter = "moods" | "all" | "favs" | "mine" | "hidden" | "seasonal" | `cat:${string}` | `sec:${string}` | `fam:${string}`;

/** One quiet line: account sync is working, waiting or offline. Tap to retry. */
function SyncLine({ userId }: { userId: number }) {
  const sync = useLookSyncStatus();
  const pending = sync.pending;
  const text = sync.state === "syncing" ? "Syncing looks…"
    : sync.state === "offline" ? "Offline · saved on this device"
    : sync.state === "error" ? "Couldn't sync · tap to retry"
    : pending > 0 ? `${pending} change${pending === 1 ? "" : "s"} waiting`
    : sync.state === "synced" ? "Looks synced"
    : "On this account";
  return (
    <button type="button" className={`looks-sync ${sync.state}`} onClick={() => void syncLooks(userId)}
      disabled={sync.state === "syncing"} title={sync.message} aria-label={sync.message ? `${text}. ${sync.message}` : text}
      data-testid="looks-sync" aria-live="polite">
      <span className="looks-sync-dot" aria-hidden />
      {text}
    </button>
  );
}

export default function Looks() {
  const { user } = useAuth();
  const tier = (user?.tier || "free") as TierType;
  const [, navigate] = useLocation();
  const search = useSearch();
  const newId = new URLSearchParams(search).get("new");
  const moodId = moodById(new URLSearchParams(search).get("mood"))?.id ?? null;
  const lp = useLookPrefs();

  const [saved, setSaved] = useState<SavedLook[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [filter, setFilter] = useState<Filter>(newId ? "mine" : "moods");
  const [query, setQuery] = useState("");
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [menu, setMenu] = useState<Entry | null>(null);
  const [categoriesOpen, setCategoriesOpen] = useState(false);
  const [moveOpen, setMoveOpen] = useState<Entry[] | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [recipe, setRecipe] = useState<{ entry: Entry; photo: ComparePhoto } | null>(null);

  const rev = useLibraryRevision();
  const reload = () => library.list().then(l => { setSaved(l); setLoaded(true); });
  useEffect(() => { refreshPreviewSource(); reload(); }, [rev]); // eslint-disable-line react-hooks/exhaustive-deps
  // The photo Kinora's looks are shown on: your choice, else your latest photo
  const [photos, setPhotos] = useState<{ id: string; url: string; name: string }[]>([]);
  const [pick, setPick] = useState<string | null>(previewPick.get());
  useEffect(() => {
    let urls: string[] = [];
    gallery.list().then(list => {
      const imgs = list.filter(i => i.blob.type.startsWith("image/")).slice(0, 8);
      urls = imgs.map(i => URL.createObjectURL(i.blob));
      setPhotos(imgs.map((i, k) => ({ id: i.id, url: urls[k], name: i.name })));
    });
    return () => urls.forEach(u => URL.revokeObjectURL(u));
  }, []);
  const shownOn = pick && (pick === "sample" || photos.some(p => p.id === pick)) ? pick : photos[0]?.id ?? "sample";
  const choosePreview = (id: string) => { previewPick.set(id === photos[0]?.id ? null : id); setPick(id); };

  const entries = useMemo<Entry[]>(() => [
    ...saved.map(l => ({
      key: lookKey.saved(l.id), kind: "saved" as const, id: l.id, name: l.name,
      sub: l.category, saved: l, params: l.params, custom: l.custom ?? null,
    })),
    ...LOOKS.map(l => ({
      key: lookKey.builtin(l.id), kind: "builtin" as const, id: l.id, name: l.name,
      // Japanese names and the season ride along in the subtitle (and in search)
      sub: [l.nameJa, l.family ?? sectionOf(l), l.season?.label].filter(Boolean).join(" · "), section: sectionOf(l), family: l.family, params: { ...DEFAULT_PARAMS, look: l.id },
    })),
  ], [saved]);

  const categories = useMemo(() => allCategories(saved, lp), [saved, lp]);
  const hidden = useMemo(() => new Set(lp.hidden), [lp]);
  const favs = useMemo(() => new Set(lp.favs), [lp]);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (filter === "moods" && !q) return [];
    let list = entries.filter(e => (filter === "hidden" ? hidden.has(e.key) : !hidden.has(e.key)));
    if (filter === "favs") list = list.filter(e => favs.has(e.key));
    else if (filter === "mine") list = list.filter(e => e.kind === "saved");
    else if (filter === "seasonal") { const order = seasonalLooks().map(l => l.id); list = list.filter(e => e.kind === "builtin" && order.includes(e.id)).sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id)); }
    else if (filter.startsWith("cat:")) list = list.filter(e => e.kind === "saved" && e.saved!.category === filter.slice(4));
    else if (filter === "sec:Film") list = list.filter(e => e.kind === "builtin" && !!e.section && FILM_SECTIONS.includes(e.section));
    else if (filter.startsWith("sec:")) list = list.filter(e => e.kind === "builtin" && e.section === filter.slice(4));
    else if (filter.startsWith("fam:")) list = list.filter(e => e.kind === "builtin" && e.family === filter.slice(4));
    if (q) list = list.filter(e => `${e.name} ${e.sub}`.toLowerCase().includes(q));
    // Favourites first, then your own looks, then Kinora's
    return [...list].sort((a, b) => Number(favs.has(b.key)) - Number(favs.has(a.key)) || Number(b.kind === "saved") - Number(a.kind === "saved"));
  }, [entries, filter, query, hidden, favs]);

  const thumbs = useLookImageThumbs(
    visible.map(e => ({ key: e.key, params: e.kind === "builtin" ? builtinParams(e.id, {}) : { ...DEFAULT_PARAMS, ...e.params }, custom: e.custom, stored: e.saved?.thumb })),
    loaded,
    shownOn,
  );

  const showMoods = filter === "moods" && !query.trim();
  // /looks?mood=… opens on that mood
  useEffect(() => {
    if (!moodId) return;
    setFilter("moods");
    const t = setTimeout(() => document.getElementById(`mood-${moodId}`)?.scrollIntoView({ block: "start", behavior: "smooth" }), 250);
    return () => clearTimeout(t);
  }, [moodId]);

  useEffect(() => {
    if (!newId || !loaded) return;
    const fresh = saved.find(l => l.id === newId);
    if (!fresh) return;
    setStatus(`“${fresh.name}” is saved. Tap it to see it, then Use this look.`);
    setTimeout(() => document.getElementById(`look-${lookKey.saved(newId)}`)?.scrollIntoView({ block: "center", behavior: "smooth" }), 200);
  }, [newId, loaded]); // eslint-disable-line react-hooks/exhaustive-deps

  // ------------------------------------------------------------ actions
  const apply = async (e: Entry) => {
    const latest = (await gallery.list())[0];
    if (!latest) { setStatus("Import a photo in Develop first, then apply looks to it."); navigate("/lab"); return; }
    const ref = e.kind === "saved" ? e.id : lookKey.builtin(e.id);
    navigate(`/lab?photo=${encodeURIComponent(latest.id)}&apply=${encodeURIComponent(ref)}`);
  };
  const exportable = (e: Entry): ExportableLook => ({ name: e.name, params: e.params, custom: e.custom });
  const save = async (l: SavedLook) => { await library.put(l); setSaved(s => s.map(x => (x.id === l.id ? l : x))); };
  const remove = async (list: Entry[]) => {
    const ids = list.filter(e => e.kind === "saved").map(e => e.id);
    if (!ids.length) return;
    if (!window.confirm(ids.length === 1 ? `Delete “${list[0].name}”? This can't be undone.` : `Delete ${ids.length} saved looks? This can't be undone.`)) return;
    for (const id of ids) await library.remove(id);
    setSaved(s => s.filter(l => !ids.includes(l.id)));
    setStatus(ids.length === 1 ? "Look deleted." : `${ids.length} looks deleted.`);
  };
  const duplicate = async (e: Entry) => {
    const copy = await duplicateLook({ name: e.name, params: e.params, custom: e.custom, category: e.saved?.category, thumb: e.saved?.thumb ?? thumbs[e.key], refThumbs: e.saved?.refThumbs });
    setSaved(s => [copy, ...s]); setStatus(`Made “${copy.name}”. Rename it or move it to a category.`);
  };
  const moveTo = async (list: Entry[], category: string) => {
    for (const e of list) if (e.kind === "saved") await save({ ...e.saved!, category });
    setStatus(`Moved ${list.filter(e => e.kind === "saved").length === 1 ? "look" : "looks"} to ${category}.`);
  };
  const exportPack = async (list: Entry[], name: string) => {
    try { setStatus(`Building ${name}…`); await download(await lutPack(list.map(exportable), name), `${slug(name)}_luts.zip`); track("pack_download"); setStatus(`${name}: ${list.length} LUTs exported.`); }
    catch (err) { setStatus((err as Error).message || "Export failed. Try again."); }
  };

  const selectedEntries = visible.filter(e => selected.has(e.key));
  const toggleSelect = (key: string) => setSelected(s => { const n = new Set(s); if (n.has(key)) n.delete(key); else n.add(key); return n; });
  const endSelect = () => { setSelecting(false); setSelected(new Set()); };

  // ------------------------------------------------------------ filter chips
  const counts = {
    all: entries.filter(e => !hidden.has(e.key)).length,
    mine: entries.filter(e => e.kind === "saved" && !hidden.has(e.key)).length,
    favs: entries.filter(e => favs.has(e.key) && !hidden.has(e.key)).length,
    hidden: entries.filter(e => hidden.has(e.key)).length,
  };
  const chips: { f: Filter; label: string; n?: number }[] = [
    { f: "moods", label: "By mood", n: MOODS.length },
    { f: "all", label: "All", n: counts.all },
    ...(counts.favs ? [{ f: "favs" as Filter, label: "Favourites", n: counts.favs }] : []),
    { f: "mine", label: "My looks", n: counts.mine },
    // Seasonal: in season it sits up front; out of season it's still here, after the sections
    ...(seasonalLooks().some(l => inSeason(l.season)) ? [{ f: "seasonal" as Filter, label: "Seasonal 季節", n: seasonalLooks().length }] : []),
    ...categories.filter(c => saved.some(l => l.category === c) || lp.categories.includes(c))
      .map(c => ({ f: `cat:${c}` as Filter, label: c, n: saved.filter(l => l.category === c && !hidden.has(lookKey.saved(l.id))).length })),
    ...(() => { const film = LOOKS_BY_SECTION.filter(g => FILM_SECTIONS.includes(g.section)); return film.length ? [{ f: "sec:Film" as Filter, label: "Film", n: film.reduce((n, g) => n + g.looks.filter(l => !hidden.has(lookKey.builtin(l.id))).length, 0) }] : []; })(),
    ...LOOKS_BY_SECTION.map(g => ({ f: `sec:${g.section}` as Filter, label: g.section === "Black & White" ? "B&W" : g.section, n: g.looks.filter(l => !hidden.has(lookKey.builtin(l.id))).length })),
    ...(!seasonalLooks().some(l => inSeason(l.season)) && seasonalLooks().length ? [{ f: "seasonal" as Filter, label: "Seasonal 季節", n: seasonalLooks().length }] : []),
    ...(counts.hidden ? [{ f: "hidden" as Filter, label: "Hidden", n: counts.hidden }] : []),
  ];

  const tools = [
    { entry: NAV.convert, icon: RefreshCw, locked: false, testid: "looks-tool-convert" },
    { entry: NAV.check, icon: BarChart3, locked: !canUseAnalyzer(tier), testid: "looks-tool-check" },
    { entry: NAV.repair, icon: Zap, locked: !canUseOptimizer(tier), testid: "looks-tool-repair" },
  ];

  return (
    <div className="looks-page" data-testid="looks-page">
      <header className="looks-head">
        <div className="min-w-0">
          <h2 className="looks-title">Looks</h2>
          <p className="looks-sub">Every look you've made and Kinora's film looks, shown on a real photo. Favourite, sort and hide them, or export to any editor.</p>
          {user && <SyncLine userId={user.id} />}
        </div>
        <div className="looks-head-actions">
          <Link href="/looks/compare" className="looks-btn" data-testid="looks-compare"><Columns2 className="h-4 w-4" aria-hidden /> Compare</Link>
          <Link href="/studio" className="looks-btn primary" data-testid="looks-new"><Wand2 className="h-4 w-4" aria-hidden /> Match a new look</Link>
        </div>
      </header>

      <div className="looks-toolbar">
        <label className="looks-search">
          <Search className="h-4 w-4" aria-hidden />
          <input value={query} onChange={e => setQuery(e.target.value)} placeholder="Search looks" aria-label="Search looks" data-testid="looks-search" autoFocus={new URLSearchParams(search).has("find")} />
          {query && <button type="button" onClick={() => setQuery("")} aria-label="Clear search"><X className="h-4 w-4" /></button>}
        </label>
        <button type="button" className={`looks-btn ${selecting ? "on" : ""}`} onClick={() => (selecting ? endSelect() : setSelecting(true))} data-testid="looks-select">
          {selecting ? <><X className="h-4 w-4" aria-hidden /> Done</> : <><Check className="h-4 w-4" aria-hidden /> Select</>}
        </button>
        <button type="button" className="looks-btn" onClick={() => setCategoriesOpen(true)} data-testid="looks-categories">
          <FolderInput className="h-4 w-4" aria-hidden /> Categories
        </button>
        <label className="looks-btn" data-testid="looks-import" title="Open a .kinora look file">
          <Upload className="h-4 w-4" aria-hidden /> Import
          <input type="file" accept=".kinora,application/json" multiple className="sr-only" data-testid="looks-import-input" onChange={async e => {
            const files = Array.from(e.target.files ?? []); e.target.value = "";
            const notes: string[] = []; let added = 0;
            for (const f of files) {
              try {
                const { look, warnings } = readKinora(await f.text());
                const hash = await lookContentHash(look);
                const saved = await library.list();
                let dup = saved.find(l => l.contentHash === hash);
                // Looks from before the hash was stored still need a content check.
                if (!dup) for (const l of saved) {
                  if (l.contentHash) continue;
                  try { if (await lookContentHash(l) === hash) { dup = l; break; } } catch { /* skip a malformed old row */ }
                }
                if (dup) { notes.push(`${f.name}: already saved as “${dup.name}”.`); continue; }
                await library.put(look); setSaved(s => [look, ...s]); added++;
                notes.push(...warnings);
              } catch (err) { notes.push(`${f.name}: ${(err as Error).message}`); }
            }
            setStatus(`${added ? `Imported ${added} look${added === 1 ? "" : "s"}.` : "Nothing imported."}${notes.length ? " " + notes.join(" ") : ""}`);
          }} />
        </label>
      </div>

      {!showMoods && <div className="looks-shownon" role="radiogroup" aria-label="Show Kinora looks on">
        <span>Shown on</span>
        {photos.map(ph => (
          <button key={ph.id} type="button" role="radio" aria-checked={shownOn === ph.id} className={shownOn === ph.id ? "on" : ""} onClick={() => choosePreview(ph.id)} aria-label={`Show looks on ${ph.name}`}>
            <img src={ph.url} alt="" draggable={false} />
          </button>
        ))}
        <button type="button" role="radio" aria-checked={shownOn === "sample"} className={`sample ${shownOn === "sample" ? "on" : ""}`} onClick={() => choosePreview("sample")} data-testid="looks-preview-sample">Sample</button>
        {photos.length === 0 && <Link href="/lab" className="looks-muted underline">Import a photo to see looks on your own shots</Link>}
      </div>}

      <div className="looks-chips" role="tablist" aria-label="Filter looks">
        {chips.map(c => (
          <button key={c.f} type="button" role="tab" aria-selected={filter === c.f} className={`looks-chip ${filter === c.f ? "on" : ""}`}
            onClick={() => setFilter(c.f)} data-testid={`looks-filter-${c.f.replace(/[^a-z0-9]+/gi, "-").toLowerCase()}`}>
            {c.f === "favs" && <Star className="h-3.5 w-3.5" aria-hidden />}{c.f === "hidden" && <EyeOff className="h-3.5 w-3.5" aria-hidden />}
            {c.label}{c.n !== undefined && <span>{c.n}</span>}
          </button>
        ))}
      </div>

      {(filter === "sec:Styles" || filter.startsWith("fam:")) && (
        <div className="looks-chips" role="tablist" aria-label="Style families" data-testid="looks-families">
          {STYLES_BY_FAMILY.map(g => {
            const f = `fam:${g.family}` as Filter;
            return (
              <button key={f} type="button" role="tab" aria-selected={filter === f} className={`looks-chip ${filter === f ? "on" : ""}`}
                onClick={() => setFilter(filter === f ? "sec:Styles" : f)} data-testid={`looks-family-${g.family.replace(/[^a-z0-9]+/gi, "-").toLowerCase()}`}>
                {g.family}<span>{g.looks.filter(l => !hidden.has(lookKey.builtin(l.id))).length}</span>
              </button>
            );
          })}
          <button type="button" className="looks-chip" data-testid="looks-surprise" onClick={() => {
            const pool = entries.filter(e => e.family && !hidden.has(e.key) && (!filter.startsWith("fam:") || e.family === filter.slice(4)));
            if (pool.length) apply(pool[Math.floor(Math.random() * pool.length)]);
          }}><Shuffle className="h-3.5 w-3.5" aria-hidden />Surprise me</button>
        </div>
      )}

      {status && <p className="looks-status" role="status">{status}</p>}

      {showMoods && <MoodShelves hidden={hidden} />}

      {loaded && !showMoods && visible.length === 0 && (
        <div className="looks-empty">
          {filter === "mine" || filter.startsWith("cat:")
            ? <>No saved looks here yet. Match one in <Link href="/studio" className="underline">Look Lab</Link>, or open a photo in <Link href="/lab" className="underline">Develop</Link> and tap <b>Save this look</b>.</>
            : filter === "hidden" ? "Nothing hidden. Hide a look from its menu to keep it out of Develop and Shoot."
            : "No looks match that search."}
        </div>
      )}

      <div className="looks-grid" data-testid="looks-grid">
        {visible.map(e => {
          const isSel = selected.has(e.key), isFav = favs.has(e.key), isHidden = hidden.has(e.key), isNew = e.kind === "saved" && e.id === newId;
          const ref = e.saved?.refThumbs?.[0];
          return (
            <article key={e.key} id={`look-${e.key}`} className={`looks-card ${isSel ? "sel" : ""} ${isNew ? "new" : ""} ${isHidden ? "hidden-look" : ""}`} data-testid={`look-card-${e.key}`}>
              <button type="button" className="looks-card-img k-grain" onClick={() => (selecting ? toggleSelect(e.key) : navigate(`/look/${encodeURIComponent(e.key)}`))}
                aria-label={selecting ? `${isSel ? "Deselect" : "Select"} ${e.name}` : `Open ${e.name}`}>
                {thumbs[e.key]
                  ? <img src={thumbs[e.key]} alt="" draggable={false} className={!e.saved?.thumb && shownOn === "sample" ? "wide" : undefined} />
                  : <span className="looks-card-wait" aria-hidden />}
                {ref && <img src={ref} alt="" className="looks-card-ref" title="Reference it was matched from" draggable={false} />}
                {selecting && <span className={`looks-card-check ${isSel ? "on" : ""}`} aria-hidden>{isSel && <Check className="h-4 w-4" />}</span>}
                {isHidden && <span className="looks-card-badge"><EyeOff className="h-3 w-3" aria-hidden /> Hidden</span>}
              </button>
              {!selecting && (
                <button type="button" className={`looks-card-star ${isFav ? "on" : ""}`} onClick={() => prefs.toggleFav(e.key)} aria-pressed={isFav}
                  aria-label={isFav ? `Remove ${e.name} from favourites` : `Favourite ${e.name}`} data-testid={`look-fav-${e.key}`}>
                  <Star className="h-4 w-4" aria-hidden />
                </button>
              )}
              <div className="looks-card-body">
                <div className="min-w-0">
                  <b title={e.name}><span className="lib-lcode">{lookCode(e.name)}</span> {lookTitle(e.name)}</b>
                  <span>{isNew ? "New from Look Lab" : e.kind === "saved" ? e.sub : `Kinora · ${e.sub}`}</span>
                </div>
                {!selecting && (
                  <button type="button" className="looks-card-more" onClick={() => setMenu(e)} aria-label={`More for ${e.name}`} data-testid={`look-more-${e.key}`}>
                    <MoreHorizontal className="h-5 w-5" aria-hidden />
                  </button>
                )}
              </div>
            </article>
          );
        })}
      </div>

      <section className="looks-tools" aria-labelledby="looks-tools-h">
        <h3 id="looks-tools-h">LUT tools</h3>
        <p>For LUT files from anywhere: change the format, check for banding and clipping, or repair bad points.</p>
        <div className="looks-tools-grid">
          {tools.map(t => {
            const Icon = t.icon;
            return (
              <Link key={t.entry.key} href={t.locked ? "/upgrade" : t.entry.href} className="looks-tool" data-testid={t.testid}>
                <Icon className="h-5 w-5" aria-hidden />
                <span><b>{t.entry.label}{t.locked && <Lock className="ml-1 inline h-3 w-3" aria-label="Pro plan" />}</b><span>{t.entry.hint}</span></span>
              </Link>
            );
          })}
        </div>
      </section>

      {selecting && (
        <div className="looks-bulk" role="toolbar" aria-label="Selected looks" data-testid="looks-bulk">
          <span>{selectedEntries.length} selected</span>
          <button type="button" disabled={!selectedEntries.length || selectedEntries.length > 6} title={selectedEntries.length > 6 ? "Compare up to six looks" : undefined}
            onClick={() => navigate(`/looks/compare?looks=${encodeURIComponent(selectedEntries.map(e => e.key).join(","))}`)} data-testid="looks-bulk-compare"><Columns2 className="h-4 w-4" aria-hidden /> Compare</button>
          <button type="button" disabled={!selectedEntries.length} onClick={() => exportPack(selectedEntries, "Kinora selection")}><Download className="h-4 w-4" aria-hidden /> Export</button>
          <button type="button" disabled={!selectedEntries.some(e => e.kind === "saved")} onClick={() => setMoveOpen(selectedEntries)}><FolderInput className="h-4 w-4" aria-hidden /> Move</button>
          {filter === "hidden"
            ? <button type="button" disabled={!selectedEntries.length} onClick={() => { prefs.setHidden(selectedEntries.map(e => e.key), false); endSelect(); }}><Eye className="h-4 w-4" aria-hidden /> Unhide</button>
            : <button type="button" disabled={!selectedEntries.length} onClick={() => { prefs.setHidden(selectedEntries.map(e => e.key), true); setStatus(`${selectedEntries.length} hidden from Develop and Shoot.`); endSelect(); }}><EyeOff className="h-4 w-4" aria-hidden /> Hide</button>}
          <button type="button" disabled={!selectedEntries.some(e => e.kind === "saved")} onClick={() => { remove(selectedEntries); endSelect(); }}><Trash2 className="h-4 w-4" aria-hidden /> Delete</button>
        </div>
      )}

      {menu && (
        <LookMenu entry={menu} thumb={thumbs[menu.key]} fav={favs.has(menu.key)} hidden={hidden.has(menu.key)} onClose={() => setMenu(null)}
          onApply={() => { const e = menu; setMenu(null); apply(e); }}
          onRename={async name => { if (menu.saved) await save({ ...menu.saved, name }); setStatus(`Renamed to ${name}.`); setMenu(null); }}
          onMove={() => { setMoveOpen([menu]); setMenu(null); }}
          onFav={() => prefs.toggleFav(menu.key)}
          onHide={() => { const on = !hidden.has(menu.key); prefs.setHidden([menu.key], on); setStatus(on ? `${menu.name} is hidden from Develop and Shoot. Find it under Hidden.` : `${menu.name} is back in Develop and Shoot.`); setMenu(null); }}
          onDuplicate={() => { const e = menu; setMenu(null); duplicate(e); }}
          onRecipe={async () => { const e = menu; setMenu(null); setRecipe({ entry: e, photo: await previewPhotoFor(shownOn) }); }}
          onDelete={() => { const e = menu; setMenu(null); remove([e]); }}
          onExport={async kind => {
            const l = exportable(menu);
            try {
              if (kind === "cube33" || kind === "cube65") await download(cubeFor(l, kind === "cube33" ? 33 : 65), `${slug(l.name)}${kind === "cube65" ? "_65" : ""}.cube`);
              else if (kind === "hald") await download(await haldFor(l), `${slug(l.name)}_hald.png`);
              else if (kind === "kinora") await download(new Blob([writeKinora({ ...l, created: menu.saved?.created, category: menu.saved?.category, origin: menu.saved?.origin }, lastLogSpace().id)], { type: "application/json" }), `${slug(l.name)}.kinora`);
              setStatus(`Exported ${l.name}.`);
            } catch (err) { setStatus((err as Error).message || "Export failed."); }
          }}
          onLogExport={async (spaceId, size, onProgress, project) => {
            const space = LOG_SPACES.find(s => s.id === spaceId) ?? LOG_SPACES[0];
            rememberResolveProject(project);
            if (project === "yrgb") rememberLogSpace(space.id);
            const { blob, filename } = await logCubeFor(exportable(menu), space, size, onProgress, project);
            await download(blob, filename);
            setStatus(project === "managed" ? `Exported ${menu.name} for a Resolve Color Managed (DWG) project.` : `Exported ${menu.name} for ${space.name}.`);
          }}
        />
      )}

      {recipe && (
        <RecipeSheet name={recipe.entry.name} params={recipe.entry.params} custom={recipe.entry.custom ?? null} kind={recipe.entry.kind}
          category={recipe.entry.saved?.category} origin={recipe.entry.saved?.origin} photo={recipe.photo} onClose={() => setRecipe(null)} />
      )}

      {moveOpen && (
        <Panel title={moveOpen.length === 1 ? `Move “${moveOpen[0].name}”` : `Move ${moveOpen.filter(e => e.kind === "saved").length} looks`} onClose={() => setMoveOpen(null)}>
          <p className="looks-panel-note">Choose a category. Kinora's own looks keep their sections.</p>
          <div className="looks-panel-list">
            {categories.map(c => (
              <button key={c} type="button" className="looks-row" onClick={async () => { await moveTo(moveOpen, c); setMoveOpen(null); endSelect(); }}>
                <FolderInput className="h-4 w-4" aria-hidden /> {c}
              </button>
            ))}
          </div>
          <NewCategory onAdd={async c => { prefs.addCategory(c); await moveTo(moveOpen, c); setMoveOpen(null); endSelect(); }} />
        </Panel>
      )}

      {categoriesOpen && (
        <Panel title="Categories" onClose={() => setCategoriesOpen(false)}>
          <p className="looks-panel-note">Sort your saved looks into your own categories. Deleting a category moves its looks to Unsorted.</p>
          <div className="looks-panel-list">
            {categories.map(c => (
              <CategoryRow key={c} name={c} count={saved.filter(l => l.category === c).length}
                onRename={async to => {
                  if (!to.trim() || to === c) return;
                  prefs.renameCategory(c, to); if (!lp.categories.includes(c)) prefs.addCategory(to);
                  for (const l of saved.filter(x => x.category === c)) await save({ ...l, category: to.trim() });
                  if (filter === `cat:${c}`) setFilter(`cat:${to.trim()}`);
                }}
                onDelete={async () => {
                  prefs.removeCategory(c);
                  for (const l of saved.filter(x => x.category === c)) await save({ ...l, category: "Unsorted" });
                  if (filter === `cat:${c}`) setFilter("mine");
                }} />
            ))}
          </div>
          <NewCategory onAdd={c => prefs.addCategory(c)} />
        </Panel>
      )}

      <section className="mt-12 space-y-3 border-t border-border pt-8" aria-labelledby="looks-packs" data-testid="looks-packs-section">
        <p className="k-eyebrow">Ready-made LUT packs</p>
        <h2 id="looks-packs" className="k-section-title text-lg">Kinora looks as .cube files for your editor</h2>
        <p className="looks-muted max-w-2xl text-sm">
          You can export any look above yourself. The packs save you the work: 13 film stocks (Starter) or 24 Cine Print
          looks, each baked for every camera input, sorted into folders, with a READ ME. Pro includes both.
        </p>
        <PackCards founder={false} testIdPrefix="looks" />
      </section>
    </div>
  );
}

// ---------------------------------------------------------------- per-look menu

function LookMenu({ entry, thumb, fav, hidden, onClose, onApply, onRename, onMove, onFav, onHide, onDuplicate, onRecipe, onDelete, onExport, onLogExport }: {
  entry: Entry; thumb?: string; fav: boolean; hidden: boolean; onClose: () => void;
  onApply: () => void; onRename: (name: string) => void; onMove: () => void; onFav: () => void; onHide: () => void;
  onDuplicate: () => void; onRecipe: () => void; onDelete: () => void; onExport: (k: "cube33" | "cube65" | "hald" | "kinora") => void;
  onLogExport: (spaceId: string, size: 33 | 65, onProgress: (f: number) => void, project: ResolveProject) => Promise<void>;
}) {
  const [renaming, setRenaming] = useState(false);
  const [name, setName] = useState(entry.name);
  const [project, setProject] = useState<ResolveProject>(() => lastResolveProject());
  const [simpleSpace, setSimpleSpace] = useState(lastLogSpace().id);
  const [managedSpace, setManagedSpace] = useState("davinci-intermediate");
  const space = project === "managed" ? managedSpace : simpleSpace;
  const setSpace = project === "managed" ? setManagedSpace : setSimpleSpace;
  const spaceObj = LOG_SPACES.find(s => s.id === space) ?? LOG_SPACES[0];
  const [logSize, setLogSize] = useState<33 | 65>(33);
  const [progress, setProgress] = useState<number | null>(null);
  const saved = entry.kind === "saved";
  const ref = entry.saved?.refThumbs;
  return (
    <Panel title={entry.name} onClose={onClose}>
      <div className="looks-menu-hero">
        {thumb ? <img src={thumb} alt={`${entry.name} on a photo`} /> : <span className="looks-card-wait" />}
        {ref?.length ? (
          <div className="looks-menu-refs">
            <span>Matched from</span>
            <div>{ref.map((r, i) => <img key={i} src={r} alt={`Reference ${i + 1}`} />)}</div>
          </div>
        ) : null}
      </div>
      <p className="looks-panel-note">{saved ? `${entry.sub} · saved ${new Date(entry.saved!.created).toLocaleDateString()}` : LOOKS.find(l => l.id === entry.id)?.note}</p>

      <div className="looks-panel-list">
        <button type="button" className="looks-row strong" onClick={onApply} data-testid="look-menu-apply"><Aperture className="h-4 w-4" aria-hidden /> Apply in Develop</button>
        {saved && (renaming
          ? <form className="looks-inline" onSubmit={ev => { ev.preventDefault(); if (name.trim()) onRename(name.trim()); }}>
              <input value={name} onChange={ev => setName(ev.target.value)} maxLength={60} aria-label="Look name" autoFocus />
              <button type="submit" className="looks-btn primary">Save</button>
            </form>
          : <button type="button" className="looks-row" onClick={() => setRenaming(true)} data-testid="look-menu-rename"><Pencil className="h-4 w-4" aria-hidden /> Rename</button>)}
        {saved && <button type="button" className="looks-row" onClick={onMove} data-testid="look-menu-move"><FolderInput className="h-4 w-4" aria-hidden /> Move to category</button>}
        <button type="button" className="looks-row" onClick={onFav} data-testid="look-menu-fav"><Star className="h-4 w-4" aria-hidden /> {fav ? "Remove from favourites" : "Favourite (first in Develop)"}</button>
        <button type="button" className="looks-row" onClick={onHide} data-testid="look-menu-hide">{hidden ? <><Eye className="h-4 w-4" aria-hidden /> Show in Develop & Shoot</> : <><EyeOff className="h-4 w-4" aria-hidden /> Hide from Develop & Shoot</>}</button>
        <button type="button" className="looks-row" onClick={onRecipe} data-testid="look-menu-recipe"><FileImage className="h-4 w-4" aria-hidden /> Recipe card<span className="looks-muted ml-auto text-xs">PNG to share</span></button>
        <button type="button" className="looks-row" onClick={onDuplicate} data-testid="look-menu-duplicate"><Copy className="h-4 w-4" aria-hidden /> {saved ? "Duplicate" : "Make an editable copy"}</button>
        {saved && <button type="button" className="looks-row danger" onClick={onDelete} data-testid="look-menu-delete"><Trash2 className="h-4 w-4" aria-hidden /> Delete</button>}
      </div>

      <h4 className="looks-panel-h">Export</h4>
      <div className="looks-export">
        <button type="button" className="looks-btn" onClick={() => onExport("cube33")} data-testid="look-export-cube33"><Download className="h-4 w-4" aria-hidden /> .cube</button>
        <button type="button" className="looks-btn" onClick={() => onExport("cube65")}>.cube 65</button>
        <button type="button" className="looks-btn" onClick={() => onExport("hald")}>HALD</button>
        <button type="button" className="looks-btn" onClick={() => onExport("kinora")} data-testid="look-export-kinora">.kinora</button>
      </div>
      <p className="looks-panel-note">.cube and HALD expect Rec.709 / sRGB footage: Premiere, Final Cut, CapCut, LumaFusion, Photoshop.</p>
      <div className="looks-log">
        <label>
          <span>DaVinci Resolve · camera log</span>
        </label>
        <div className="looks-export" role="group" aria-label="Resolve project type">
          {RESOLVE_PROJECTS.map(p => (
            <button key={p.id} type="button" className={`looks-chip ${project === p.id ? "on" : ""}`} aria-pressed={project === p.id}
              onClick={() => setProject(p.id)} data-testid={`look-resolve-project-${p.id}`}>{p.label}</button>
          ))}
        </div>
        <p className="looks-panel-note">{RESOLVE_PROJECTS.find(p => p.id === project)!.explain}</p>
        <label>
          <select value={space} onChange={ev => setSpace(ev.target.value)} aria-label="Footage format" className="w-full min-w-0">
            {LOG_SPACES.map(s => <option key={s.id} value={s.id}>{project === "managed" ? managedLabel(s) : s.name}</option>)}
          </select>
        </label>
        {project === "managed" && <p className="looks-panel-note">{managedHint(spaceObj)}</p>}
        <div className="looks-export">
          <button type="button" className={`looks-chip ${logSize === 33 ? "on" : ""}`} onClick={() => setLogSize(33)}>33</button>
          <button type="button" className={`looks-chip ${logSize === 65 ? "on" : ""}`} onClick={() => setLogSize(65)}>65</button>
          <button type="button" className="looks-btn primary" disabled={progress !== null} data-testid="look-export-log"
            onClick={async () => { setProgress(0); try { await onLogExport(space, logSize, f => setProgress(f), project); } finally { setProgress(null); } }}>
            <Download className="h-4 w-4" aria-hidden /> {progress !== null ? `Baking ${Math.round(progress * 100)}%` : "Export for Resolve"}
          </button>
        </div>
      </div>
    </Panel>
  );
}

function CategoryRow({ name, count, onRename, onDelete }: { name: string; count: number; onRename: (to: string) => void; onDelete: () => void }) {
  const [edit, setEdit] = useState(false);
  const [v, setV] = useState(name);
  return edit
    ? <form className="looks-inline" onSubmit={e => { e.preventDefault(); onRename(v); setEdit(false); }}>
        <input value={v} onChange={e => setV(e.target.value)} maxLength={40} aria-label={`Rename ${name}`} autoFocus />
        <button type="submit" className="looks-btn primary">Save</button>
      </form>
    : <div className="looks-row">
        <FolderInput className="h-4 w-4" aria-hidden />
        <span className="flex-1">{name} <span className="looks-muted">· {count}</span></span>
        <button type="button" className="looks-icon" onClick={() => setEdit(true)} aria-label={`Rename ${name}`}><Pencil className="h-4 w-4" /></button>
        <button type="button" className="looks-icon" onClick={onDelete} aria-label={`Delete category ${name}`}><Trash2 className="h-4 w-4" /></button>
      </div>;
}

function NewCategory({ onAdd }: { onAdd: (name: string) => void }) {
  const [v, setV] = useState("");
  return (
    <form className="looks-inline" onSubmit={e => { e.preventDefault(); if (v.trim()) { onAdd(v.trim()); setV(""); } }}>
      <input value={v} onChange={e => setV(e.target.value)} placeholder="New category, e.g. Tokyo nights" maxLength={40} aria-label="New category name" data-testid="looks-new-category" />
      <button type="submit" className="looks-btn" disabled={!v.trim()}><Plus className="h-4 w-4" aria-hidden /> Add</button>
    </form>
  );
}

/** A bottom sheet on phones, a centred panel on desktop. */
function Panel({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", k); return () => window.removeEventListener("keydown", k);
  }, [onClose]);
  return (
    <div className="looks-overlay" onClick={onClose}>
      <div className="looks-panel" role="dialog" aria-modal="true" aria-label={title} onClick={e => e.stopPropagation()} data-testid="looks-panel">
        <div className="looks-panel-top">
          <h3>{title}</h3>
          <button type="button" className="looks-icon" onClick={onClose} aria-label="Close"><X className="h-5 w-5" /></button>
        </div>
        {children}
      </div>
    </div>
  );
}
