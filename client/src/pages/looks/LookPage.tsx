import { useEffect, useMemo, useState } from "react";
import { Link, useLocation } from "wouter";
import { ArrowLeft, ArrowLeftRight, Bookmark, Box, Check, Columns2, Copy, Share2 } from "lucide-react";
import { DEFAULT_PARAMS, LOOKS, sectionOf, type CustomLut, type LabParams } from "@/lib/lab/pipeline";
import { gallery, library, useLibraryRevision, type SavedLook } from "@/lib/lab/gallery";
import { decodeTo } from "@/lib/lab/pairs";
import { builtinParams, lookKey, prefs, useLookPrefs } from "@/lib/lab/looklib";
import { lookCode, lookIso, lookTitle, processFor } from "@/pages/lab/develop/film";
import { useLookThumbs, type SourcePixels } from "@/pages/lab/develop/thumbs";
import { SAMPLES, VIBE, useSample, type SampleKey } from "@/pages/onboarding/samples";
import { haptic } from "@/lib/motion";
import { useDarkStatusBar } from "@/lib/native/statusbar";

/**
 * Look (/look/:key), an L3 detail page (docs/design/prototype: Look). One look,
 * rendered by the engine on a sample or your own photo, with what it is and the
 * two things you do with it: use it on a photo, or get it as a LUT.
 * key is "k:<id>" for Kinora's looks and "s:<id>" for your saved ones.
 */

interface Resolved {
  key: string; name: string; code: string; title: string; kind: string; note: string;
  params: LabParams; custom: CustomLut | null; grain: number; halation: number; iso: number | null; proc: string | null;
  saved?: SavedLook;
}

const SAMPLE_KEYS = Object.keys(SAMPLES) as SampleKey[];
function sampleFor(id: string): SampleKey {
  const v = VIBE.find(([, l]) => l === id);
  if (v) return v[0];
  let h = 0; for (const c of id) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return SAMPLE_KEYS[h % SAMPLE_KEYS.length];
}

const grainWord = (g: number) => (g <= 0.01 ? "None" : g < 0.1 ? "Fine" : g < 0.22 ? "Medium" : "Heavy");
const halWord = (h: number) => (h <= 0.01 ? "None" : h < 0.15 ? "Soft" : h < 0.35 ? "Glowing" : "Strong");

function useResolved(key: string): Resolved | null | undefined {
  const [saved, setSaved] = useState<SavedLook | null | undefined>(undefined);
  const isSaved = key.startsWith("s:");
  const rev = useLibraryRevision();
  useEffect(() => {
    if (!isSaved) return;
    let alive = true;
    library.list().then((l) => alive && setSaved(l.find((x) => x.id === key.slice(2)) ?? null));
    return () => { alive = false; };
  }, [key, isSaved, rev]);
  return useMemo(() => {
    if (isSaved) {
      if (saved === undefined) return undefined;
      if (!saved) return null;
      const p = { ...DEFAULT_PARAMS, ...saved.params };
      return {
        key, name: saved.name, code: lookCode(saved.name), title: saved.name,
        kind: saved.origin === "looklab" ? "Made in Look Lab" : `${saved.category} · saved`,
        note: saved.origin === "looklab" ? "A look Kinora learned from your references." : "A look you saved from Develop.",
        params: p, custom: saved.custom ?? null, grain: p.grain ?? 0, halation: p.halation ?? 0, iso: null, proc: null, saved,
      };
    }
    const l = LOOKS.find((x) => lookKey.builtin(x.id) === key);
    if (!l) return null;
    const p = builtinParams(l.id, l.texture ? { grain: l.texture.grain, halation: l.texture.halation } : {});
    return {
      key, name: l.name, code: lookCode(l.name), title: lookTitle(l.name),
      kind: [l.family ?? sectionOf(l), l.nameJa].filter(Boolean).join(" · "),
      note: l.note, params: p, custom: null, grain: l.texture?.grain ?? 0, halation: l.texture?.halation ?? 0,
      iso: lookIso(l.name), proc: ["Cinema", "Photo", "Black & White", "Slide & Instant"].includes(sectionOf(l) as string) ? processFor(l) : null,
    };
  }, [key, isSaved, saved]);
}

export default function LookPage({ lookKey: key }: { lookKey: string }) {
  useDarkStatusBar();
  const [, navigate] = useLocation();
  const look = useResolved(key);
  const lp = useLookPrefs();
  const fav = lp.favs.includes(key);

  // Shown on: a sample by default, or your latest photo
  const [mine, setMine] = useState<{ url: string; px: SourcePixels } | null>(null);
  const [on, setOn] = useState<"sample" | "mine">("sample");
  useEffect(() => {
    let alive = true, url = "";
    gallery.list().then(async (l) => {
      const it = l.find((i) => i.blob.type.startsWith("image/"));
      if (!it || !alive) return;
      const px = await decodeTo(it.blob, { edge: 720 });
      url = URL.createObjectURL(it.blob);
      if (alive) setMine({ url, px }); else URL.revokeObjectURL(url);
    }).catch(() => undefined);
    return () => { alive = false; if (url) URL.revokeObjectURL(url); };
  }, []);
  const sk = sampleFor(key.slice(2));
  const samplePx = useSample(SAMPLES[sk].src, 720);
  const src = on === "mine" && mine ? mine.px : samplePx;
  const jobs = useMemo(() => (look ? [{ key: look.key, params: look.params, custom: look.custom }] : []), [look]);
  const after = useLookThumbs(src, jobs)[key];
  const before = on === "mine" && mine ? mine.url : SAMPLES[sk].src;

  const [v, setV] = useState(46);
  const [copied, setCopied] = useState(false);
  const [used, setUsed] = useState(false);
  useEffect(() => { if (look) document.title = `${look.name} · Kinora`; }, [look]);

  if (look === undefined) return <div className="lk-page" aria-busy="true" />;
  if (look === null) {
    return (
      <div className="lk-page"><div className="lk-scroll">
        <header className="lk-hrow"><button type="button" className="dk-ibtn dk-glass" onClick={() => history.length > 1 ? history.back() : navigate("/looks")} aria-label="Back"><ArrowLeft aria-hidden /></button><span /><span /></header>
        <div className="dk-empty dk-glass"><p className="dk-serif" style={{ fontSize: 26 }}>Look not found</p><p className="dk-fine">It may have been deleted on this device.</p><Link href="/looks" className="dk-btn-amber">All looks</Link></div>
      </div></div>
    );
  }

  const share = async () => {
    const url = `${location.origin}/look/${encodeURIComponent(key)}`;
    try { if (navigator.share && look.key.startsWith("k:")) { await navigator.share({ title: look.name, url }); return; } } catch { return; }
    try { await navigator.clipboard.writeText(url); setCopied(true); setTimeout(() => setCopied(false), 1600); } catch { /* clipboard blocked */ }
  };
  const copyCode = async () => {
    try { await navigator.clipboard.writeText(look.code); } catch { /* clipboard blocked */ }
    setCopied(true); haptic(8); setTimeout(() => setCopied(false), 1600);
  };
  const use = () => { setUsed(true); haptic(12); setTimeout(() => navigate(`/lab?apply=${encodeURIComponent(key)}`), 260); };

  return (
    <div className="lk-page" data-testid="look-page">
      <div className="lk-bd" aria-hidden="true">{after ? <img src={after} alt="" /> : <img src={before} alt="" />}</div>
      <div className="lk-scroll">
        <header className="lk-hrow">
          <button type="button" className="dk-ibtn dk-glass" onClick={() => (history.length > 1 ? history.back() : navigate("/looks"))} aria-label="Back" data-testid="look-back"><ArrowLeft aria-hidden /></button>
          <span className="dk-eyebrow-c">Look</span>
          <button type="button" className="dk-ibtn dk-glass" onClick={share} aria-label="Share look"><Share2 aria-hidden /></button>
        </header>

        <div className="lk-title">
          <div className="lk-top">
            <span className="lk-lcd"><b>{look.code}</b></span>
            <button type="button" className={`lk-copy dk-glass ${copied ? "is-done" : ""}`} onClick={copyCode} data-testid="look-copy">
              {copied ? <><Check aria-hidden /> Copied</> : <><Copy aria-hidden /> Copy code</>}
            </button>
          </div>
          <h1 className="dk-serif lk-h">{look.title}</h1>
          <p className="lk-kind">{look.kind}</p>
        </div>

        <div className="kob-ba lk-ba" style={{ "--v": `${v}%` } as React.CSSProperties}>
          <img className="kob-ba-raw" src={before} alt="" draggable={false} />
          {after ? <img className="kob-ba-g" src={after} alt={`${look.name}, rendered by Kinora`} draggable={false} /> : <i className="kob-ba-g kob-dev" aria-hidden="true" />}
          <span className="dk-code kob-ba-tag is-l">Original</span><span className="dk-code kob-ba-tag is-r">{look.code}</span>
          <span className="kob-ba-line"><span className="kob-ba-knob"><ArrowLeftRight aria-hidden /></span></span>
          <input type="range" min={0} max={100} value={v} onChange={(e) => setV(Number(e.target.value))} aria-label={`Compare the original with ${look.name}. Slide to reveal the look.`} />
        </div>
        <div className="lk-on" role="radiogroup" aria-label="Shown on">
          <button type="button" role="radio" aria-checked={on === "sample"} className="dk-glass" onClick={() => setOn("sample")}>Sample</button>
          <button type="button" role="radio" aria-checked={on === "mine"} className="dk-glass" disabled={!mine} onClick={() => setOn("mine")} data-testid="look-on-mine">Your latest photo</button>
        </div>
        <p className="lk-engine">Rendered on this device with Kinora's film engine · original on the left</p>

        <p className="lk-desc">{look.note}</p>
        <dl className="lk-specs" aria-label="Look facts">
          <div><dt>Code</dt><dd>{look.code}</dd></div>
          {look.iso ? <div><dt>ISO</dt><dd>{look.iso}</dd></div> : look.proc ? <div><dt>Process</dt><dd>{look.proc}</dd></div> : null}
          <div><dt>Grain</dt><dd>{grainWord(look.grain)}</dd></div>
          <div><dt>Halation</dt><dd>{halWord(look.halation)}</dd></div>
          <div><dt>LUT</dt><dd>.CUBE</dd></div>
        </dl>

        <div className="lk-row2">
          <Link href={`/lab?apply=${encodeURIComponent(key)}&export=1`} className="lk-btn dk-glass" data-testid="look-get-lut"><Box aria-hidden /> Get the LUT</Link>
          <Link href={`/looks/compare?looks=${encodeURIComponent(key)}`} className="lk-btn dk-glass" data-testid="look-compare"><Columns2 aria-hidden /> Compare</Link>
        </div>
        <p className="dk-fine lk-fine">Get the LUT opens Export with this look on your latest photo: CapCut, Resolve, Apple Log, D-Log M and more. Your photos stay on this device.</p>
      </div>

      <div className="lk-dock dk-glass-hi">
        <button type="button" className="dk-ibtn lk-save" aria-pressed={fav} aria-label={fav ? "Saved. Remove from favourites" : "Save to favourites"} onClick={() => { prefs.toggleFav(key); haptic(6); }} data-testid="look-save">
          <Bookmark aria-hidden />
        </button>
        <button type="button" className={`lk-use ${used ? "is-done" : ""}`} onClick={use} data-testid="look-use">
          {used ? <Check aria-hidden /> : null}<span>{used ? "Opening Develop" : "Use this look"}</span>
        </button>
      </div>
    </div>
  );
}
