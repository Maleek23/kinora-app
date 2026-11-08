import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation, useSearch } from "wouter";
import { Aperture, Check, ChevronLeft, ChevronRight, Columns2, Plus, Search, X, ZoomIn } from "lucide-react";
import {
  GRID_EDGE, MAX_LOOKS, SAMPLE_PHOTOS, allLooks, compareEngine, galleryIdFor, samplePhotos, userPhotos,
  type CompareLook, type ComparePhoto, type SampleCredit,
} from "@/lib/lab/compare";
import { useLookPrefs } from "@/lib/lab/looklib";

/**
 * Compare (/looks/compare): up to six looks side by side across your photos and
 * Kinora's sample photos. Tap a cell for a full-screen split (before/after, or
 * one look against another) with a zoom loupe, then open the photo in Develop.
 */

const DEFAULT_LOOKS = ["k:kinora-k1", "k:film-p400", "k:style-golden-hour"];
const DETAIL_EDGE = 1600;

type Detail = { photo: number; look: string | null };

export default function Compare() {
  const search = useSearch();
  const [, navigate] = useLocation();
  const lp = useLookPrefs();
  const [looks, setLooks] = useState<CompareLook[]>([]);
  const [mine, setMine] = useState<ComparePhoto[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [useMine, setUseMine] = useState(true);
  const [useSamples, setUseSamples] = useState(true);
  const [showOriginal, setShowOriginal] = useState(true);
  const [picking, setPicking] = useState(false);
  const [detail, setDetail] = useState<Detail | null>(null);
  const lastCell = useRef<HTMLElement | null>(null);

  useEffect(() => {
    Promise.all([allLooks(), userPhotos()]).then(([l, p]) => { setLooks(l); setMine(p); setLoaded(true); });
  }, []);

  // The chosen looks live in the URL, so a comparison can be bookmarked and Back works
  const fromUrl = new URLSearchParams(search).get("looks");
  const chosenKeys = useMemo(() => {
    const keys = fromUrl !== null ? fromUrl.split(",").filter(Boolean) : (lp.favs.length ? lp.favs : DEFAULT_LOOKS);
    return [...new Set(keys)].slice(0, MAX_LOOKS);
  }, [fromUrl, lp.favs]);
  const chosen = useMemo(() => chosenKeys.map(k => looks.find(l => l.key === k)).filter((l): l is CompareLook => !!l), [chosenKeys, looks]);
  const setChosen = (keys: string[]) => navigate(`/looks/compare?looks=${encodeURIComponent(keys.join(","))}`, { replace: true });

  const photos = useMemo(() => [...(useMine ? mine : []), ...(useSamples ? samplePhotos() : [])], [mine, useMine, useSamples]);
  const credits = useMemo(() => {
    const seen = new Map<string, SampleCredit & { names: string[] }>();
    for (const p of photos) if (p.sample) {
      const c = p.sample.credit, k = c.author + c.license;
      const e = seen.get(k) ?? { ...c, names: [] }; e.names.push(p.name); seen.set(k, e);
    }
    return [...seen.values()];
  }, [photos]);

  // Look columns scroll sideways under one header; keep them in step
  const headRef = useRef<HTMLDivElement>(null), bodyRef = useRef<HTMLDivElement>(null);
  const syncHead = () => { if (headRef.current && bodyRef.current) headRef.current.scrollLeft = bodyRef.current.scrollLeft; };

  const columns: (CompareLook | null)[] = [...(showOriginal ? [null] : []), ...chosen];
  const open = (photo: number, look: string | null, el: HTMLElement) => { lastCell.current = el; setDetail({ photo, look }); };
  const close = useCallback(() => { setDetail(null); setTimeout(() => lastCell.current?.focus(), 0); }, []);

  return (
    <div className="cmp-page" data-testid="compare-page">
      <header className="looks-head">
        <div className="min-w-0">
          <h2 className="looks-title">Compare looks</h2>
          <p className="looks-sub">Pick up to six looks and see them on many photos at once. Tap any photo to compare two side by side.</p>
        </div>
      </header>

      <section className="cmp-controls" aria-label="What to compare">
        <div className="looks-chips cmp-chosen" data-testid="compare-chosen" role="group" aria-label={`Looks being compared, ${chosen.length} of ${MAX_LOOKS}`}>
          <button type="button" className="looks-chip cmp-add" onClick={() => setPicking(true)} disabled={!loaded} data-testid="compare-add">
            <Plus className="h-4 w-4" aria-hidden /> {chosen.length ? "Looks" : "Add looks"}<span>{chosen.length}/{MAX_LOOKS}</span>
          </button>
          {chosen.map(l => (
            <span key={l.key} className="cmp-pill">
              <span className="truncate">{l.name}</span>
              <button type="button" onClick={() => setChosen(chosenKeys.filter(k => k !== l.key))} aria-label={`Remove ${l.name}`} data-testid={`compare-remove-${l.key}`}>
                <X className="h-3.5 w-3.5" aria-hidden />
              </button>
            </span>
          ))}
        </div>
        <div className="looks-chips" role="group" aria-label="Photos to compare on">
          <button type="button" className={`looks-chip ${useMine && mine.length ? "on" : ""}`} aria-pressed={useMine && !!mine.length} disabled={!mine.length}
            onClick={() => setUseMine(v => !v || !useSamples ? true : false)} data-testid="compare-src-mine">
            Your photos<span>{mine.length}</span>
          </button>
          <button type="button" className={`looks-chip ${useSamples ? "on" : ""}`} aria-pressed={useSamples}
            onClick={() => setUseSamples(v => (!v || !(useMine && mine.length) ? true : false))} data-testid="compare-src-samples">
            Sample photos<span>{SAMPLE_PHOTOS.length}</span>
          </button>
          <button type="button" className={`looks-chip ${showOriginal ? "on" : ""}`} aria-pressed={showOriginal} onClick={() => setShowOriginal(v => !v)} data-testid="compare-original">
            Original
          </button>
        </div>
        {loaded && !mine.length && <p className="looks-status">Your own photos show here once you import some in <Link href="/lab" className="underline">Develop</Link>.</p>}
      </section>

      {loaded && !chosen.length ? (
        <div className="looks-empty">No looks to compare yet. <button type="button" className="underline" onClick={() => setPicking(true)}>Choose up to six</button> to see them side by side.</div>
      ) : (
        <div className="cmp-matrix" style={{ ["--cmp-cols" as string]: columns.length }}>
          <div className="cmp-heads" ref={headRef} aria-hidden>
            <div className="cmp-track">
              {columns.map(l => <div key={l?.key ?? "orig"} className="cmp-head" title={l?.name ?? "Original"}>{l?.name ?? "Original"}</div>)}
            </div>
          </div>
          <div className="cmp-body" ref={bodyRef} onScroll={syncHead} data-testid="compare-grid">
            {photos.map((ph, pi) => (
              <div key={ph.key} className="cmp-row" role="group" aria-label={ph.name}>
                <div className="cmp-rowhead"><b>{ph.name}</b>{ph.sample ? <span>Sample · {ph.sample.credit.license}</span> : <span>Your photo</span>}</div>
                <div className="cmp-track">
                  {columns.map(l => (
                    <Cell key={l?.key ?? "orig"} look={l} photo={ph} eager={pi < 2} onOpen={el => open(pi, l?.key ?? null, el)} />
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {credits.length > 0 && (
        <footer className="cmp-credits" data-testid="compare-credits">
          <h3>Sample photo credits</h3>
          <ul>
            {credits.map(c => (
              <li key={c.author + c.license}>
                {c.names.join(", ")}: <a href={c.source} target="_blank" rel="noreferrer">{c.author}</a>,{" "}
                {c.licenseUrl ? <a href={c.licenseUrl} target="_blank" rel="noreferrer">{c.license}</a> : c.license}
                {/^CC BY/.test(c.license) ? ". Shown here through Kinora's looks (colour changed)." : "."}
              </li>
            ))}
          </ul>
        </footer>
      )}

      {picking && (
        <LookPicker looks={looks} chosen={chosenKeys} favs={lp.favs} hidden={lp.hidden} onClose={() => setPicking(false)}
          onDone={keys => { setChosen(keys); setPicking(false); }} />
      )}
      {detail && photos[detail.photo] && (
        <DetailView photos={photos} looks={chosen} start={detail} onClose={close}
          onOpen={async (photo, look) => {
            const id = await galleryIdFor(photo);
            const ref = look.saved ? look.saved.id : look.key;
            navigate(`/lab?photo=${encodeURIComponent(id)}&apply=${encodeURIComponent(ref)}`);
          }} />
      )}
    </div>
  );
}

// ---------------------------------------------------------------- one cell

function useRendered(look: CompareLook | null, photo: ComparePhoto, edge: number, when = true) {
  const eng = compareEngine();
  const [url, setUrl] = useState<string | undefined>(() => eng.cached(look, photo, edge));
  useEffect(() => {
    if (!when) return;
    let alive = true;
    const hit = eng.cached(look, photo, edge);
    setUrl(hit);
    if (!hit) eng.render(look, photo, edge).then(u => { if (alive) setUrl(u); }).catch(() => undefined);
    return () => { alive = false; };
  }, [look?.key, look?.params, photo.key, edge, when]); // eslint-disable-line react-hooks/exhaustive-deps
  return url;
}

function Cell({ look, photo, eager, onOpen }: { look: CompareLook | null; photo: ComparePhoto; eager?: boolean; onOpen: (el: HTMLElement) => void }) {
  const ref = useRef<HTMLButtonElement>(null);
  // the first rows render straight away (all looks side by side); the rest as they come near the screen
  const [seen, setSeen] = useState(!!eager);
  // render only what is on (or near) the screen, so long grids stay fast on phones
  useEffect(() => {
    const el = ref.current; if (!el || seen) return;
    const io = new IntersectionObserver(es => { if (es.some(e => e.isIntersecting)) { setSeen(true); io.disconnect(); } }, { rootMargin: "300px" });
    io.observe(el); return () => io.disconnect();
  }, [seen]);
  const url = useRendered(look, photo, GRID_EDGE, seen);
  const name = look?.name ?? "Original";
  return (
    <button ref={ref} type="button" className="cmp-cell" onClick={() => onOpen(ref.current!)} aria-label={`${name} on ${photo.name}. Open to compare`}
      data-testid={`compare-cell-${look?.key ?? "orig"}`}>
      {url ? <img src={url} alt="" draggable={false} /> : <span className="looks-card-wait" aria-hidden />}
      <span className="cmp-cell-name" aria-hidden>{name}</span>
    </button>
  );
}

// ---------------------------------------------------------------- choosing looks

function LookPicker({ looks, chosen, favs, hidden, onClose, onDone }: {
  looks: CompareLook[]; chosen: string[]; favs: string[]; hidden: string[]; onClose: () => void; onDone: (keys: string[]) => void;
}) {
  const [sel, setSel] = useState<string[]>(chosen);
  const [q, setQ] = useState("");
  const full = sel.length >= MAX_LOOKS;
  const list = useMemo(() => {
    const t = q.trim().toLowerCase();
    const fav = new Set(favs), hid = new Set(hidden);
    return looks.filter(l => !hid.has(l.key) && (!t || l.name.toLowerCase().includes(t)))
      .sort((a, b) => Number(fav.has(b.key)) - Number(fav.has(a.key)) || Number(!!b.saved) - Number(!!a.saved));
  }, [looks, q, favs, hidden]);
  const toggle = (k: string) => setSel(s => (s.includes(k) ? s.filter(x => x !== k) : s.length >= MAX_LOOKS ? s : [...s, k]));
  useEscape(onClose);
  return (
    <div className="looks-overlay" onClick={onClose}>
      <div className="looks-panel cmp-picker" role="dialog" aria-modal="true" aria-label="Choose looks to compare" onClick={e => e.stopPropagation()} data-testid="compare-picker">
        <div className="looks-panel-top">
          <h3>Choose looks <span className="looks-muted">· {sel.length} of {MAX_LOOKS}</span></h3>
          <button type="button" className="looks-icon" onClick={onClose} aria-label="Close"><X className="h-5 w-5" /></button>
        </div>
        <label className="looks-search">
          <Search className="h-4 w-4" aria-hidden />
          <input value={q} onChange={e => setQ(e.target.value)} placeholder="Search looks" aria-label="Search looks" autoFocus data-testid="compare-picker-search" />
        </label>
        <p className="looks-panel-note" aria-live="polite">{full ? "That's six. Remove one to add another." : "Favourites and your own looks come first."}</p>
        <div className="looks-panel-list cmp-picker-list" role="group" aria-label="Looks">
          {list.map(l => {
            const on = sel.includes(l.key);
            return (
              <button key={l.key} type="button" className={`looks-row ${on ? "strong" : ""}`} aria-pressed={on} disabled={!on && full}
                onClick={() => toggle(l.key)} data-testid={`compare-pick-${l.key}`}>
                <span className={`cmp-check ${on ? "on" : ""}`} aria-hidden>{on && <Check className="h-3.5 w-3.5" />}</span>
                <span className="flex-1 truncate">{l.name}</span>
                <span className="looks-muted text-xs">{l.saved ? "Yours" : "Kinora"}</span>
              </button>
            );
          })}
        </div>
        <div className="cmp-picker-foot">
          <button type="button" className="looks-btn" onClick={() => setSel([])} disabled={!sel.length}>Clear</button>
          <button type="button" className="looks-btn primary" onClick={() => onDone(sel)} data-testid="compare-picker-done">
            {sel.length ? `Compare ${sel.length} look${sel.length === 1 ? "" : "s"}` : "Done"}
          </button>
        </div>
      </div>
    </div>
  );
}

function useEscape(fn: () => void) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") fn(); };
    window.addEventListener("keydown", k); return () => window.removeEventListener("keydown", k);
  }, [fn]);
}

// ---------------------------------------------------------------- full-screen split

const LENS = 84, ZOOM = 3;

function DetailView({ photos, looks, start, onClose, onOpen }: {
  photos: ComparePhoto[]; looks: CompareLook[]; start: Detail; onClose: () => void;
  onOpen: (photo: ComparePhoto, look: CompareLook) => Promise<void>;
}) {
  const [pi, setPi] = useState(start.photo);
  const photo = photos[pi];
  const first = looks.find(l => l.key === start.look) ?? looks[0];
  const [mode, setMode] = useState<"ba" | "ab">("ba");
  const [aKey, setAKey] = useState(first?.key ?? "");
  const [bKey, setBKey] = useState((looks.find(l => l.key !== first?.key) ?? first)?.key ?? "");
  const lookA = looks.find(l => l.key === aKey) ?? first;
  const lookB = looks.find(l => l.key === bKey) ?? first;
  // before/after: the original on the left, the look on the right; A/B: two looks
  const left = mode === "ba" ? null : lookA ?? null, right = mode === "ba" ? lookA ?? null : lookB ?? null;
  const leftUrl = useRendered(left, photo, DETAIL_EDGE);
  const rightUrl = useRendered(right, photo, DETAIL_EDGE);
  const [split, setSplit] = useState(0.5);
  const [loupe, setLoupe] = useState(false);
  const [lens, setLens] = useState<{ x: number; y: number; touch: boolean } | null>(null);
  const [opening, setOpening] = useState(false);
  const stageRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const [fit, setFit] = useState({ w: 0, h: 0 });
  const [ar, setAr] = useState(1);
  useEscape(onClose);
  useEffect(() => { closeRef.current?.focus(); }, []);
  useEffect(() => { if (leftUrl) { const i = new Image(); i.onload = () => setAr(i.naturalWidth / i.naturalHeight); i.src = leftUrl; } }, [leftUrl]);
  // fit the photo inside the stage, so the split line sits on the picture
  useLayoutEffect(() => {
    const el = stageRef.current; if (!el) return;
    const ro = new ResizeObserver(() => { const w = el.clientWidth, h = el.clientHeight; setFit(w / h > ar ? { w: h * ar, h } : { w, h: w / ar }); });
    ro.observe(el); return () => ro.disconnect();
  }, [ar]);

  const frameRef = useRef<HTMLDivElement>(null);
  const at = (e: React.PointerEvent) => { const r = frameRef.current!.getBoundingClientRect(); return { x: Math.min(Math.max(e.clientX - r.left, 0), r.width), y: Math.min(Math.max(e.clientY - r.top, 0), r.height) }; };
  const dragging = useRef(false);
  const onDown = (e: React.PointerEvent) => {
    dragging.current = true; (e.target as Element).setPointerCapture?.(e.pointerId);
    const p = at(e);
    if (loupe) setLens({ ...p, touch: e.pointerType !== "mouse" }); else setSplit(p.x / fit.w);
  };
  const onMove = (e: React.PointerEvent) => {
    const p = at(e);
    if (loupe) { if (dragging.current || e.pointerType === "mouse") setLens({ ...p, touch: e.pointerType !== "mouse" }); }
    else if (dragging.current) setSplit(p.x / fit.w);
  };
  const onUp = (e: React.PointerEvent) => { dragging.current = false; if (loupe && e.pointerType !== "mouse") setLens(null); };

  const sx = split * fit.w;
  const step = (d: number) => { setPi(i => (i + d + photos.length) % photos.length); setLens(null); };
  const leftName = left?.name ?? "Original", rightName = right?.name ?? "Original";
  const applyLook = right ?? lookA;

  // the loupe: a circle magnifying both sides around the pointer, the split carried through
  const lensView = lens && leftUrl && rightUrl && (() => {
    const bw = fit.w * ZOOM, bh = fit.h * ZOOM;
    const pos = `${-(lens.x * ZOOM - LENS)}px ${-(lens.y * ZOOM - LENS)}px`;
    const cut = Math.min(Math.max((sx - lens.x) * ZOOM + LENS, 0), LENS * 2);
    const top = lens.touch ? lens.y - LENS * 2 - 24 : lens.y - LENS;
    return (
      <div className="cmp-lens" style={{ left: lens.x - LENS, top, width: LENS * 2, height: LENS * 2 }} aria-hidden data-testid="compare-lens">
        <div style={{ backgroundImage: `url(${leftUrl})`, backgroundSize: `${bw}px ${bh}px`, backgroundPosition: pos }} />
        <div style={{ backgroundImage: `url(${rightUrl})`, backgroundSize: `${bw}px ${bh}px`, backgroundPosition: pos, clipPath: `inset(0 0 0 ${cut}px)` }} />
      </div>
    );
  })();

  return (
    <div className="cmp-detail" role="dialog" aria-modal="true" aria-label={`Compare on ${photo.name}`} data-testid="compare-detail">
      <div className="cmp-detail-top">
        <button ref={closeRef} type="button" className="cmp-round" onClick={onClose} aria-label="Close comparison" data-testid="compare-close"><X className="h-5 w-5" /></button>
        <div className="cmp-seg" role="radiogroup" aria-label="Compare">
          <button type="button" role="radio" aria-checked={mode === "ba"} className={mode === "ba" ? "on" : ""} onClick={() => setMode("ba")} data-testid="compare-mode-ba">Before / after</button>
          <button type="button" role="radio" aria-checked={mode === "ab"} className={mode === "ab" ? "on" : ""} onClick={() => setMode("ab")} disabled={looks.length < 2} data-testid="compare-mode-ab">Look A / B</button>
        </div>
        <button type="button" className={`cmp-round ${loupe ? "on" : ""}`} aria-pressed={loupe} onClick={() => { setLoupe(v => !v); setLens(null); }} aria-label="Loupe: magnify where you touch" title="Loupe" data-testid="compare-loupe">
          <ZoomIn className="h-5 w-5" />
        </button>
      </div>

      <div className="cmp-stage" ref={stageRef}>
        <div ref={frameRef} className={`cmp-frame ${loupe ? "loupe" : ""}`} style={{ width: fit.w, height: fit.h }}
          onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp} onPointerLeave={e => e.pointerType === "mouse" && setLens(null)}
          data-testid="compare-frame">
          {leftUrl ? <img src={leftUrl} alt={`${photo.alt}, ${leftName}`} draggable={false} /> : <span className="looks-card-wait" aria-hidden />}
          {rightUrl && <img src={rightUrl} alt={`${photo.alt}, ${rightName}`} draggable={false} style={{ clipPath: `inset(0 0 0 ${sx}px)` }} />}
          <span className="cmp-tag left">{leftName}</span>
          <span className="cmp-tag right">{rightName}</span>
          <div className="cmp-divider" style={{ left: sx }}>
            <span role="slider" tabIndex={0} aria-label="Split position" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(split * 100)}
              aria-valuetext={`${Math.round(split * 100)}% ${leftName}`} data-testid="compare-split"
              onKeyDown={e => {
                const d = e.key === "ArrowLeft" ? -0.05 : e.key === "ArrowRight" ? 0.05 : e.key === "Home" ? -1 : e.key === "End" ? 1 : 0;
                if (d) { e.preventDefault(); setSplit(s => Math.min(1, Math.max(0, s + d))); }
              }}>
              <Columns2 className="h-4 w-4" aria-hidden />
            </span>
          </div>
          {lensView}
        </div>
      </div>

      <div className="cmp-detail-bar">
        {mode === "ab" && (
          <div className="cmp-ab">
            <label><span>A · left</span>
              <select value={aKey} onChange={e => setAKey(e.target.value)} data-testid="compare-a">{looks.map(l => <option key={l.key} value={l.key}>{l.name}</option>)}</select>
            </label>
            <label><span>B · right</span>
              <select value={bKey} onChange={e => setBKey(e.target.value)} data-testid="compare-b">{looks.map(l => <option key={l.key} value={l.key}>{l.name}</option>)}</select>
            </label>
          </div>
        )}
        {mode === "ba" && looks.length > 1 && (
          <div className="cmp-ab single">
            <label><span>Look</span>
              <select value={aKey} onChange={e => setAKey(e.target.value)} data-testid="compare-look">{looks.map(l => <option key={l.key} value={l.key}>{l.name}</option>)}</select>
            </label>
          </div>
        )}
        <div className="cmp-detail-actions">
          <button type="button" className="cmp-round" onClick={() => step(-1)} aria-label="Previous photo" disabled={photos.length < 2}><ChevronLeft className="h-5 w-5" /></button>
          <span className="cmp-detail-count" aria-live="polite">{photo.name} · {pi + 1} of {photos.length}</span>
          <button type="button" className="cmp-round" onClick={() => step(1)} aria-label="Next photo" disabled={photos.length < 2}><ChevronRight className="h-5 w-5" /></button>
        </div>
        {applyLook && (
          <button type="button" className="looks-btn primary cmp-open" disabled={opening} data-testid="compare-open-develop"
            onClick={async () => { setOpening(true); try { await onOpen(photo, applyLook); } finally { setOpening(false); } }}>
            <Aperture className="h-4 w-4" aria-hidden /> {opening ? "Opening…" : <>Open in Develop<span className="cmp-open-sub">with {applyLook.name}</span></>}
          </button>
        )}
        {photo.sample && <p className="cmp-detail-credit">Photo: {photo.sample.credit.author}, {photo.sample.credit.license}</p>}
      </div>
    </div>
  );
}

