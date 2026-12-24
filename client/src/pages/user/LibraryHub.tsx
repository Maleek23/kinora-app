import { SettingsGroup } from "@/components/settings/SettingsGroup";
import { useEffect, useMemo, useState } from "react";
import { Link, useLocation, useSearch } from "wouter";
import { BarChart3, BookOpen, Box, Check, CheckSquare, ChevronRight, Columns2, Download, Film, Layers, Plus, RefreshCw, Wand2, Zap } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { gallery, labRolls, library, useLibraryRevision, type GalleryItem, type SavedLook } from "@/lib/lab/gallery";
import { rollStage, type LabRoll } from "@/lib/lab/shoot";
import { useFlag } from "@/lib/flags";
import { TripsList } from "@/components/trips/TripsList";
import { DEFAULT_PARAMS, LOOKS } from "@/lib/lab/pipeline";
import { builtinParams, lookKey, useLookPrefs } from "@/lib/lab/looklib";
import { lookCode, lookTitle } from "@/pages/lab/develop/film";
import { useLookThumbs } from "@/pages/lab/develop/thumbs";
import { SAMPLES, useSample } from "@/pages/onboarding/samples";
import { SafeThumb } from "@/components/lab/SafeThumb";
import { BatchBar } from "./LibraryBatch";
import { MoodTiles } from "@/pages/looks/MoodShelves";

/**
 * Library (tab, L1): what's yours, in four sections (docs/design/prototype: Library).
 *  Photos: everything you've developed or shot, on this device
 *  Rolls: rolls from Shoot, developing or back from the lab, and the diary
 *  Looks: favourites, the looks you made, packs
 *  Exports: LUTs for your editor and the LUT tools
 * Photos never leave the device; everything here reads local storage.
 */

type Sec = "photos" | "rolls" | "trips" | "looks" | "exports";
const ALL_SECS: [Sec, string][] = [["photos", "Photos"], ["rolls", "Rolls"], ["trips", "Trips"], ["looks", "Looks"], ["exports", "Exports"]];
const PAGE = 48;

const dayLabel = (t: number) => new Date(t).toLocaleDateString(undefined, { day: "numeric", month: "short" });
export function codeFor(it: GalleryItem): string | null {
  const id = it.params?.look;
  if (it.custom && id === "custom") return "LOOK";
  const l = LOOKS.find((x) => x.id === id);
  const c = l ? lookCode(l.name) : null;
  return c && c !== "RAW" ? c : null;
}

export default function LibraryHub() {
  const search = useSearch();
  const [, navigate] = useLocation();
  const q = new URLSearchParams(search).get("s");
  const trips = useFlag("trips");
  const SECS = trips ? ALL_SECS : ALL_SECS.filter(([k]) => k !== "trips");
  const sec: Sec = SECS.some(([k]) => k === q) ? (q as Sec) : "photos";
  const setSec = (k: Sec) => navigate(k === "photos" ? "/library" : `/library?s=${k}`, { replace: true });

  const [photos, setPhotos] = useState<GalleryItem[] | null>(null);
  const [rev, setRev] = useState(0);
  useEffect(() => {
    let alive = true;
    gallery.list().then((l) => alive && setPhotos(l)).catch(() => alive && setPhotos([]));
    return () => { alive = false; };
  }, [rev]);

  const i = SECS.findIndex(([k]) => k === sec);
  return (
    <div className="dk-hub lib" data-testid="library-hub">
      <div className="dk-seg dk-glass lib-seg" role="tablist" aria-label="Library sections"
        onKeyDown={(e) => {
          if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
          e.preventDefault();
          const n = SECS[(i + (e.key === "ArrowRight" ? 1 : SECS.length - 1)) % SECS.length][0];
          setSec(n); requestAnimationFrame(() => document.getElementById(`lib-tab-${n}`)?.focus());
        }}>
        {SECS.map(([k, l]) => (
          <button key={k} id={`lib-tab-${k}`} type="button" role="tab" aria-selected={k === sec} aria-controls="lib-panel"
            tabIndex={k === sec ? 0 : -1} onClick={() => setSec(k)} data-testid={`library-tab-${k}`}>{l}</button>
        ))}
      </div>
      <div id="lib-panel" role="tabpanel" aria-labelledby={`lib-tab-${sec}`} className="lib-body">
        {sec === "photos" && <Photos photos={photos} reload={() => setRev((r) => r + 1)} />}
        {sec === "rolls" && <Rolls photos={photos} />}
        {sec === "trips" && <TripsList />}
        {sec === "looks" && <MyLooks />}
        {sec === "exports" && <Exports latest={photos?.[0] ?? null} />}
      </div>
    </div>
  );
}

/* ---------- Photos ---------- */
function Photos({ photos, reload }: { photos: GalleryItem[] | null; reload: () => void }) {
  const [n, setN] = useState(PAGE);
  const [selecting, setSelecting] = useState(false);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [note, setNote] = useState<string | null>(null);
  useEffect(() => { if (!note) return; const t = setTimeout(() => setNote(null), 4200); return () => clearTimeout(t); }, [note]);
  const toggle = (id: string) => setPicked((s) => { const x = new Set(s); if (x.has(id)) x.delete(id); else x.add(id); return x; });
  const shown = useMemo(() => (photos ?? []).filter((p) => p.blob.type.startsWith("image/")).slice(0, n), [photos, n]);
  const urls = useMemo(() => shown.map((p) => URL.createObjectURL(p.blob)), [shown]);
  useEffect(() => () => urls.forEach((u) => URL.revokeObjectURL(u)), [urls]);
  const total = (photos ?? []).filter((p) => p.blob.type.startsWith("image/")).length;

  if (photos === null) return <div className="lib-grid" aria-busy="true">{Array.from({ length: 9 }, (_, k) => <span key={k} className="lib-ph" />)}</div>;
  if (!total) {
    return (
      <div className="dk-empty dk-glass">
        <p className="dk-serif" style={{ fontSize: 21, lineHeight: 1.1 }}>No photos yet</p>
        <p className="dk-fine">Develop a photo or shoot one, and it lands here. Nothing uploads.</p>
        <Link href="/lab" className="dk-btn-amber" data-testid="library-import"><Plus className="h-4 w-4" aria-hidden /> Develop a photo</Link>
      </div>
    );
  }
  return (
    <>
      <div className="lib-bar">
        <span className="dk-eyebrow-c">{total} {total === 1 ? "photo" : "photos"} · on this device</span>
        <span className="flex items-center gap-2">
          <button type="button" className={`lib-pill dk-glass${selecting ? " is-on" : ""}`} onClick={() => { setSelecting((v) => !v); setPicked(new Set()); }} data-testid="library-select">
            <CheckSquare aria-hidden /> {selecting ? "Done" : "Select"}
          </button>
          <Link href="/lab" className="lib-pill dk-glass" data-testid="library-all-photos"><Plus aria-hidden /> Import</Link>
        </span>
      </div>
      {note && <p className="lib-note" role="status" data-testid="library-note">{note}</p>}
      <div className="lib-grid">
        {shown.map((p, k) => {
          const code = codeFor(p);
          const inner = <>
            <SafeThumb src={urls[k]} loading="lazy" />
            {code && <span className="dk-code lib-code">{code}</span>}
            <span className="lib-when">{dayLabel(p.created)}</span>
            {selecting && <span className={`lib-check${picked.has(p.id) ? " is-on" : ""}`} aria-hidden="true">{picked.has(p.id) && <Check />}</span>}
          </>;
          return selecting ? (
            <button key={p.id} type="button" className={`lib-tile${picked.has(p.id) ? " is-picked" : ""}`} aria-pressed={picked.has(p.id)}
              aria-label={`${picked.has(p.id) ? "Deselect" : "Select"} ${p.name}`} onClick={() => toggle(p.id)} data-testid="library-photo">{inner}</button>
          ) : (
            <Link key={p.id} href={`/lab?photo=${encodeURIComponent(p.id)}`} className="lib-tile" aria-label={`Develop ${p.name}, ${dayLabel(p.created)}${code ? `, look ${code}` : ""}`} data-testid="library-photo">{inner}</Link>
          );
        })}
      </div>
      {total > n && <button type="button" className="lib-more dk-glass" onClick={() => setN((x) => x + PAGE)}>Show more ({total - n})</button>}
      {selecting && (
        <BatchBar items={(photos ?? []).filter((p) => picked.has(p.id))} all={picked.size > 0 && picked.size === total}
          onSelectAll={() => setPicked((s) => (s.size === total ? new Set() : new Set((photos ?? []).filter((p) => p.blob.type.startsWith("image/")).map((p) => p.id))))}
          onDone={() => { setSelecting(false); setPicked(new Set()); }}
          onChanged={(t) => { setNote(t); reload(); }} />
      )}
    </>
  );
}

/* ---------- Rolls ---------- */
function Rolls({ photos }: { photos: GalleryItem[] | null }) {
  const [lab, setLab] = useState<LabRoll[]>([]);
  useEffect(() => { labRolls.list().then(setLab).catch(() => setLab([])); }, []);
  const now = Date.now();
  const rolls = useMemo(() => {
    const by = new Map<string, { id: string; name: string; frames: GalleryItem[] }>();
    for (const p of photos ?? []) {
      if (!p.rollId) continue;
      const r = by.get(p.rollId) ?? { id: p.rollId, name: p.rollName || "Roll", frames: [] };
      r.frames.push(p); by.set(p.rollId, r);
    }
    return [...by.values()];
  }, [photos]);
  const developing = lab.filter((r) => rollStage(r, now) === "lab");
  const first = useMemo(() => rolls.map((r) => URL.createObjectURL(r.frames[r.frames.length - 1].blob)), [rolls]);
  useEffect(() => () => first.forEach((u) => URL.revokeObjectURL(u)), [first]);

  return (
    <>
      {developing.length > 0 && (
        <section aria-labelledby="lib-dev">
          <div className="dk-section-h"><h2 id="lib-dev" className="dk-eyebrow-c">At the lab</h2></div>
          <div className="dk-list dk-glass">
            {developing.map((r) => (
              <div key={r.id} className="dk-row"><span className="dk-ic-sq"><Film /></span>
                <span className="min-w-0"><b>{r.name}</b><small>{r.count} frames · back {new Date(r.readyAt ?? now).toLocaleString(undefined, { weekday: "short", hour: "numeric", minute: "2-digit" })}</small></span>
              </div>
            ))}
          </div>
        </section>
      )}
      {rolls.length ? (
        <div className="dk-list dk-glass">
          {rolls.map((r, k) => (
            <Link key={r.id} href={`/lab?roll=${encodeURIComponent(r.id)}`} className="dk-row" data-testid="library-roll">
              <img className="lib-rthumb" src={first[k]} alt="" />
              <span className="min-w-0"><b>{r.name}</b><small>{r.frames.length} {r.frames.length === 1 ? "frame" : "frames"} · {dayLabel(r.frames[r.frames.length - 1].created)}</small></span>
              <ChevronRight className="dk-chev" aria-hidden />
            </Link>
          ))}
        </div>
      ) : (
        <div className="dk-empty dk-glass">
          <p className="dk-serif" style={{ fontSize: 20, lineHeight: 1.1 }}>No rolls yet</p>
          <p className="dk-fine">In Shoot, switch to Roll: pick a stock, shoot 24 or 36 frames, and they develop together.</p>
          <Link href="/lab?camera=1" className="dk-btn-amber" data-testid="library-shoot-roll"><Film className="h-4 w-4" aria-hidden /> Shoot a roll</Link>
        </div>
      )}
      <Group id="lib-diary" title="Diary" rows={[{ href: "/lab?diary=1", icon: BookOpen, title: "Clip diary", sub: "One clip a day, made into a film" }]} />
    </>
  );
}

/* ---------- Looks ---------- */
type LookChip = "saved" | "mine" | "packs";
function MyLooks() {
  const lp = useLookPrefs();
  const [chip, setChip] = useState<LookChip>("saved");
  const [saved, setSaved] = useState<SavedLook[] | null>(null);
  const rev = useLibraryRevision();
  useEffect(() => { library.list().then(setSaved).catch(() => setSaved([])); }, [rev]);

  const rows = useMemo(() => {
    const list = saved ?? [];
    const fromKey = (key: string) => {
      if (key.startsWith("k:")) { const l = LOOKS.find((x) => x.id === key.slice(2)); return l ? { key, name: l.name, sub: l.family ?? "Kinora look", params: builtinParams(l.id, {}), custom: null, thumb: undefined as string | undefined } : null; }
      const s = list.find((x) => x.id === key.slice(2));
      return s ? { key, name: s.name, sub: s.category, params: { ...DEFAULT_PARAMS, ...s.params }, custom: s.custom ?? null, thumb: s.thumb } : null;
    };
    if (chip === "saved") return lp.favs.map(fromKey).filter((x): x is NonNullable<typeof x> => !!x);
    if (chip === "mine") return list.map((s) => fromKey(lookKey.saved(s.id))).filter((x): x is NonNullable<typeof x> => !!x);
    return [];
  }, [chip, lp.favs, saved]);

  const px = useSample(SAMPLES.tallinn.src, 160);
  const jobs = useMemo(() => rows.filter((r) => !r.thumb).map((r) => ({ key: r.key, params: r.params, custom: r.custom })), [rows]);
  const thumbs = useLookThumbs(px, jobs);

  return (
    <>
      <div className="lib-bar">
        <div className="lib-chips" role="group" aria-label="Which looks">
          {([["saved", "Saved"], ["mine", "Mine"], ["packs", "Packs"]] as [LookChip, string][]).map(([k, l]) => (
            <button key={k} type="button" className="lib-chip dk-glass" aria-pressed={chip === k} onClick={() => setChip(k)} data-testid={`library-looks-${k}`}>{l}</button>
          ))}
        </div>
        <Link href="/studio" className="lib-pill is-amber" data-testid="library-make-look"><Wand2 aria-hidden /> Make a look</Link>
      </div>
      {chip === "packs" ? (
        <div className="dk-list dk-glass">
          <Row href="/downloads" icon={Download} title="Packs you own" sub="Download them again any time" />
          <Row href="/looks#looks-packs" icon={Layers} title="Browse packs" sub="Night, Seasons, Cine and more, as .cube files" />
        </div>
      ) : rows.length ? (
        <div className="dk-list dk-glass">
          {rows.map((r) => (
            <Link key={r.key} href={`/look/${encodeURIComponent(r.key)}`} className="dk-row" data-testid="library-look">
              {r.thumb || thumbs[r.key] ? <img className="lib-rthumb" src={r.thumb ?? thumbs[r.key]} alt="" /> : <span className="lib-rthumb lib-ph" aria-hidden />}
              <span className="min-w-0"><b><span className="lib-lcode">{lookCode(r.name)}</span> {lookTitle(r.name)}</b><small>{r.sub}</small></span>
              <ChevronRight className="dk-chev" aria-hidden />
            </Link>
          ))}
        </div>
      ) : (
        <div className="dk-empty dk-glass">
          <p className="dk-serif" style={{ fontSize: 20, lineHeight: 1.1 }}>{chip === "saved" ? "Nothing saved yet" : "No looks of your own yet"}</p>
          <p className="dk-fine">{chip === "saved" ? "Tap the bookmark on any look to keep it here, first in Develop and Shoot." : "Look Lab builds one from a reference photo you love."}</p>
          {chip === "saved"
            ? <Link href="/looks" className="dk-btn-amber">Browse looks</Link>
            : <Link href="/studio" className="dk-btn-amber"><Wand2 className="h-4 w-4" aria-hidden /> Make a look</Link>}
        </div>
      )}
      {chip === "saved" && !rows.length && saved !== null && <MoodTiles />}
      <div className="dk-list dk-glass">
        <Row href="/looks/compare" icon={Columns2} title="Compare looks" sub="Up to six looks side by side on your photos" />
      </div>
      <Link href="/looks" className="lib-all" data-testid="library-all-looks">All looks <ChevronRight aria-hidden /></Link>
      {chip !== "packs" && <p className="lib-engine">Thumbnails rendered with Kinora's film engine</p>}
    </>
  );
}

/* ---------- Exports ---------- */
function Exports({ latest }: { latest: GalleryItem | null }) {
  return (
    <>
      <div className="dk-list dk-glass">
        <Row href={latest ? `/lab?photo=${encodeURIComponent(latest.id)}&export=1` : "/looks"} icon={Box} title="Export a LUT"
          sub={latest ? "Your latest photo's look, for CapCut, Resolve, Apple Log, D-Log M and more" : "Pick a look, then Get the LUT"} testid="library-export-lut" />
        <Row href="/downloads" icon={Download} title="Purchases & downloads" sub="Packs you own, ready to download again" />
      </div>
      <Group id="lib-tools" title="LUT tools" rows={[
        { href: "/convert", icon: RefreshCw, title: "Convert a LUT", sub: "Re-save .cube, .3dl or .lut as a clean .cube" },
        { href: "/analyze", icon: BarChart3, title: "Check a LUT", sub: "Find banding and clipping" },
        { href: "/optimize", icon: Zap, title: "Repair a LUT", sub: "Smooth and fix bad points" },
      ]} />
      <p className="dk-fine">Every LUT is baked on this device from the look. Your photos aren't uploaded to export.</p>
    </>
  );
}

function Row({ href, icon: Icon, title, sub, testid }: { href: string; icon: LucideIcon; title: string; sub: string; testid?: string }) {
  return (
    <Link href={href} className="dk-row" data-testid={testid ?? `row-${href.replace(/[^a-z]+/g, "-")}`}>
      <span className="dk-ic-sq"><Icon /></span>
      <span className="min-w-0"><b>{title}</b><small>{sub}</small></span>
      <ChevronRight className="dk-chev" aria-hidden />
    </Link>
  );
}

interface GroupRow { href: string; icon: LucideIcon; title: string; sub: string }

export function Group({ id, title, rows, fold }: { id: string; title: string; rows: GroupRow[]; fold?: string }) {
  // fold: collapsed to one row with this hint, for the long, rarely used lists
  if (fold) return (
    <SettingsGroup id={id} title={title} hint={fold} testId={id}>
      <div className="dk-list sg-list">{rows.map((r) => <Row key={r.href + r.title} {...r} />)}</div>
    </SettingsGroup>
  );
  return (
    <section aria-labelledby={id}>
      <div className="dk-section-h"><h2 id={id} className="dk-eyebrow-c">{title}</h2></div>
      <div className="dk-list dk-glass">
        {rows.map((r) => <Row key={r.href + r.title} {...r} />)}
      </div>
    </section>
  );
}
