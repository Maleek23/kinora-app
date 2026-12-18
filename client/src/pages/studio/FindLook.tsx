import { useEffect, useRef, useState } from "react";
import { useLocation } from "wouter";
import { ArrowLeftRight, ImagePlus, Loader2, ScanSearch } from "lucide-react";
import { FIND_EDGE, FIND_SIZE, aspectGap, findLook, lookParams, sameColour, verdictOf, type FindPixels, type LookMatch } from "@/lib/lab/findlook";
import { lookPixelsAsync } from "@/lib/lab/colorworker";
import { lookKey } from "@/lib/lab/looklib";
import { lookCode, lookTitle } from "@/pages/lab/develop/film";
import { toDataUrl } from "@/components/lut/lookPreview";

/**
 * Find the look (Look Lab): the same shot before and after a grade, and Kinora
 * names the look that made the after. Runs on this device; nothing is uploaded.
 * The search tries all of Kinora's looks in the colour worker, so the screen
 * keeps moving while it works.
 */

type Phase = "setup" | "search" | "result";
interface Frames { before: Blob; after: Blob }
interface Preview { after: string; before: FindPixels; looks: Record<string, string> }

/** Both pictures cropped (from the centre) to the same shape and scaled to `edge` on the long side. */
async function decodePair(f: Frames, edge: number): Promise<{ before: FindPixels; after: FindPixels; gap: number }> {
  const [a, b] = await Promise.all([createImageBitmap(f.before), createImageBitmap(f.after)]);
  try {
    const t = Math.min(a.width / a.height, b.width / b.height);
    const w = t >= 1 ? edge : Math.round(edge * t), h = t >= 1 ? Math.round(edge / t) : edge;
    const draw = (img: ImageBitmap): FindPixels => {
      const r = img.width / img.height;
      const sw = r > t ? img.height * t : img.width, sh = r > t ? img.height : img.width / t;
      const c = document.createElement("canvas"); c.width = w; c.height = h;
      const g = c.getContext("2d", { willReadFrequently: true })!;
      g.imageSmoothingQuality = "high";
      g.drawImage(img, (img.width - sw) / 2, (img.height - sh) / 2, sw, sh, 0, 0, w, h);
      return { data: g.getImageData(0, 0, w, h).data, width: w, height: h };
    };
    return { before: draw(a), after: draw(b), gap: aspectGap(a, b) };
  } finally { a.close(); b.close(); }
}

/** A look's short label: its code where it has one (N-500T), otherwise its name (Cyanotype). */
const tagOf = (name: string) => (/\d/.test(lookCode(name)) ? lookCode(name) : lookTitle(name));
const toUrl = (p: FindPixels) => toDataUrl(new ImageData(new Uint8ClampedArray(p.data), p.width, p.height));

export function FindLook({ onStep, onCustom, onBackdrop, customNeedsPlan }: {
  onStep: (step: number) => void;
  onCustom: (f: Frames) => void;
  /** The after picture, for Look Lab's blurred backdrop, as the other two tabs have */
  onBackdrop: (url: string | null) => void;
  /** Building a custom look from two frames is a Plus and Pro feature */
  customNeedsPlan: boolean;
}) {
  const [, navigate] = useLocation();
  const [files, setFiles] = useState<Partial<Frames>>({});
  const [urls, setUrls] = useState<{ before?: string; after?: string }>({});
  const [phase, setPhase] = useState<Phase>("setup");
  const [done, setDone] = useState(0);
  const [total, setTotal] = useState(0);
  const [matches, setMatches] = useState<LookMatch[]>([]);
  const [pick, setPick] = useState<string | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [gap, setGap] = useState(0);
  const [split, setSplit] = useState(0.5);
  const [error, setError] = useState<string | null>(null);
  const abort = useRef<AbortController | null>(null);

  useEffect(() => { onStep(phase === "setup" ? 1 : phase === "search" ? 2 : 3); }, [phase, onStep]);
  useEffect(() => () => abort.current?.abort(), []);
  // Picture links: a replaced one is released straight away, the rest when the screen closes
  const urlsRef = useRef(urls); urlsRef.current = urls;
  useEffect(() => () => Object.values(urlsRef.current).forEach(u => u && URL.revokeObjectURL(u)), []);
  useEffect(() => { onBackdrop(urls.after ?? urls.before ?? null); }, [urls, onBackdrop]);
  useEffect(() => () => onBackdrop(null), [onBackdrop]);

  const setFile = (k: keyof Frames, f: File) => {
    setFiles(x => ({ ...x, [k]: f }));
    setUrls(u => { if (u[k]) URL.revokeObjectURL(u[k]!); return { ...u, [k]: URL.createObjectURL(f) }; });
  };

  const run = async () => {
    if (!files.before || !files.after) return;
    const ac = new AbortController(); abort.current = ac;
    setError(null); setPhase("search"); setDone(0); setPreview(null);
    try {
      const f = files as Frames;
      const small = await decodePair(f, FIND_EDGE);
      setGap(small.gap);
      const m = await findLook(small.before, small.after,
        (params, strip, signal) => lookPixelsAsync(strip, params, null, FIND_SIZE, signal),
        { signal: ac.signal, onProgress: (n, t) => { setDone(n); setTotal(t); } });
      const big = await decodePair(f, 720);
      setMatches(m); setPick(m[0].id);
      setPreview({ after: toUrl(big.after), before: big.before, looks: {} });
      setPhase("result");
    } catch (e) {
      if ((e as Error).name === "AbortError") return;
      setError("Those pictures couldn't be read. Try a JPEG or PNG of each."); setPhase("setup");
    }
  };

  // Render the chosen look on the before frame, once per look
  useEffect(() => {
    if (!preview || !pick || preview.looks[pick]) return;
    const ac = new AbortController();
    lookPixelsAsync(preview.before, lookParams(pick), null, 33, ac.signal)
      .then(px => setPreview(p => (p ? { ...p, looks: { ...p.looks, [pick]: toUrl({ ...p.before, data: px }) } } : p)))
      .catch(() => { /* replaced or cancelled */ });
    return () => ac.abort();
  }, [preview, pick]);

  const reset = () => { abort.current?.abort(); setPhase("setup"); setMatches([]); setPreview(null); };

  if (phase === "search") {
    const pct = total ? Math.round((done / total) * 100) : 0;
    return (
      <section className="ll-body" aria-label="Finding the look" role="status" aria-live="polite">
        <p className="ll-flabel">2 · Finding the look</p>
        <div className="fl-frames" aria-hidden="true">
          <img src={urls.before} alt="" /><img src={urls.after} alt="" />
        </div>
        <div className="ll-lcdp">
          <div className="ll-lr"><span>TRYING EVERY LOOK</span><span><b>{String(Math.min(99, pct)).padStart(2, "0")}</b><i>%</i></span></div>
          <div className="fl-bar"><span style={{ width: `${pct}%` }} /></div>
          <p className="ll-time">{total ? `${done} of ${total} looks` : "Reading the two pictures"}</p>
        </div>
        <button type="button" className="ll-ghost" onClick={reset}>Cancel</button>
      </section>
    );
  }

  if (phase === "result" && matches.length && preview) {
    const best = matches[0], chosen = matches.find(m => m.id === pick) ?? best;
    const verdict = verdictOf(best.score);
    const twins = sameColour(matches);
    const twinIds = new Set([best.id, ...twins.map(t => t.id)]);
    // Only looks that are genuinely close to the best one are worth comparing
    const others = matches.filter(m => !twinIds.has(m.id)).slice(0, 3).filter(m => m.score - best.score < 2.5);
    const lookUrl = preview.looks[chosen.id];
    return (
      <section className="ll-body" aria-label="The look" data-testid="findlook-result">
        <div>
          <p className="ll-eb">{verdict === "exact" ? "Exact match" : verdict === "close" ? "Very likely" : "Not a Kinora look"}</p>
          <h2 className="dk-serif ll-h1" data-testid="findlook-name">
            {verdict === "nearest" ? <>Closest: <em>{best.name}</em></> : <>It's <em>{best.name}</em></>}
          </h2>
          <p className="ll-lede">
            {verdict === "exact" && "Kinora's look on your before frame matches your after."}
            {verdict === "close" && "The colour matches this look. A screenshot, a re-save or a small tweak explains the rest."}
            {verdict === "nearest" && "None of Kinora's looks made this grade. This is the nearest one. For a closer match, build a custom look from these two frames."}
          </p>
          {twins.length > 0 && <p className="ll-hint">Same colour as {twins.map(t => tagOf(t.name)).join(" and ")}, so either gives this result.</p>}
          {gap > 0.05 && <p className="ll-hint">The two pictures are framed differently, so Kinora lined up their centres. If the match looks off, crop them to the same framing.</p>}
        </div>

        <div className="kob-ba ll-ba" style={{ "--v": `${split * 100}%` } as React.CSSProperties}>
          {lookUrl ? (
            <>
              <img className="kob-ba-raw" src={preview.after} alt="Your after frame" draggable={false} />
              <img className="kob-ba-g" src={lookUrl} alt={`Your before frame with ${chosen.name}`} draggable={false} />
              <span className="dk-code kob-ba-tag is-l">Your after</span><span className="dk-code kob-ba-tag is-r">{tagOf(chosen.name)}</span>
              <span className="kob-ba-line"><span className="kob-ba-knob"><ArrowLeftRight aria-hidden /></span></span>
              <input type="range" min={0} max={1} step={0.001} value={split} onChange={e => setSplit(+e.target.value)} aria-label="Compare your after with the look" />
            </>
          ) : <div className="ll-loading"><Loader2 className="animate-spin" aria-hidden /> Applying the look…</div>}
        </div>
        <p className="ll-hint">Left: your after. Right: {chosen.name} on your before.</p>

        <div className="ll-buy">
          <button type="button" className="ll-ghost" onClick={reset}>Start over</button>
          <button type="button" className="ll-amber" onClick={() => navigate(`/look/${encodeURIComponent(lookKey.builtin(chosen.id))}`)} data-testid="findlook-open">
            Open the look
          </button>
        </div>
        {verdict === "nearest" && (
          <button type="button" className="ll-ghost" onClick={() => onCustom(files as Frames)} data-testid="findlook-custom">
            Build a custom look from these two{customNeedsPlan && <span className="ll-pro">Plus</span>}
          </button>
        )}
        {others.length > 0 && (
          <>
            <p className="ll-flabel">Also close</p>
            <div className="ll-chips" role="list" aria-label="Other close looks">
              {[best, ...others].map(m => (
                <button key={m.id} type="button" role="listitem" className="ll-chip fl-chip" aria-pressed={m.id === chosen.id} onClick={() => setPick(m.id)} data-testid="findlook-alt">
                  <span>{m.name}</span>
                </button>
              ))}
            </div>
          </>
        )}

        <p className="ll-fine">Matched on this device. Your pictures weren't uploaded.</p>
      </section>
    );
  }

  return (
    <>
      <p className="ll-flabel">1 · Add the same shot twice</p>
      <div className="ll-pair">
        {(["before", "after"] as const).map(k => (
          <label key={k} className="ll-pairbox">
            <input type="file" accept="image/*" className="sr-only" data-testid={`findlook-${k}`} onChange={e => { const f = e.target.files?.[0]; if (f) setFile(k, f); e.target.value = ""; }} />
            {urls[k] ? <img src={urls[k]} alt="" /> : <ImagePlus aria-hidden />}
            <span className="dk-code">{k === "before" ? "Before · untouched" : "After · graded"}</span>
          </label>
        ))}
      </div>
      <p className="ll-hint">The after can be a screenshot. Kinora tries every one of its looks on your before and tells you which one made the after.</p>
      {error && <p className="ll-error" role="alert">{error}</p>}
      <button type="button" className="ll-amber" disabled={!files.before || !files.after} onClick={run} data-testid="findlook-run">
        <ScanSearch aria-hidden />
        Find the look
      </button>
      <p className="ll-fine">Runs on this device. Nothing is uploaded.</p>
    </>
  );
}
