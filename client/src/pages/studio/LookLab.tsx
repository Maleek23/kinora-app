import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocation } from "wouter";
import { ArrowLeft, Check, Film, ImagePlus, Images, Loader2, Plus, SplitSquareHorizontal, Upload, Wand2, X } from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { getUserTier, isGridSizeAllowed } from "@/lib/tier-utils";
import { queryClient } from "@/lib/queryClient";
import { library } from "@/lib/lab/gallery";
import { shrink } from "@/lib/lab/looklib";
import { DEFAULT_PARAMS } from "@/lib/lab/pipeline";
import { applyLut, bakeStrength, cubeToLut, decodeImage, toDataUrl, writeCube, type CustomLut } from "@/components/lut/lookPreview";
import { track } from "@/lib/analytics";
import { betaStep } from "@/lib/beta";

/**
 * Look Lab (/studio): "make my footage look like these references".
 *  1. References: images and/or videos (or a before/after pair of the same shot)
 *  2. Build: honest progress (upload, then reading references)
 *  3. Try it: before/after on any photo you add, strength
 *  4. Export as LUT (.cube 33/65), or open the look in Develop
 */

type Mode = "refs" | "pair";
type Phase = "setup" | "building" | "result";
interface RefFile { id: string; file: File; url: string; kind: "image" | "video" }
interface TestPhoto { id: string; name: string; src: Blob | string; before?: string; after?: string; img?: ImageData }
interface Result {
  lut: CustomLut; title: string; traits: string[]; samples: string[];
  report?: { name: string; used: boolean; reason?: string }[];
  texture?: { grain: number; grainSize: number; vignette: number; softness: number };
  fidelity?: number;
}

const SAMPLE_TESTS = [
  { name: "Workshop", src: "/media/reference/before.png" },
  { name: "Cliff", src: "/media/reference/cliff.png" },
  { name: "Gems", src: "/media/reference/gems.png" },
  { name: "Still life", src: "/media/reference/licorice.png" },
];

const uid = () => Math.random().toString(36).slice(2, 10);
const isVideoFile = (f: File) => f.type.startsWith("video/") || /\.(mp4|mov|webm|mkv|avi)$/i.test(f.name);

function post(url: string, form: FormData, onUpload: (f: number) => void): Promise<any> {
  // Where the API runs in this page (the offline preview), nothing is uploaded
  if ((window as any).__kinoraLocalApi) {
    onUpload(1);
    return fetch(url, { method: "POST", body: form }).then(async r => {
      const body = await r.json().catch(() => null);
      if (r.ok && body?.lutData) return body;
      throw new Error(body?.error || "Couldn't build the look. Try again.");
    });
  }
  return new Promise((resolve, reject) => {
    const x = new XMLHttpRequest();
    x.open("POST", url); x.withCredentials = true;
    x.upload.onprogress = e => { if (e.lengthComputable) onUpload(e.loaded / e.total); };
    x.onload = () => {
      let body: any = null; try { body = JSON.parse(x.responseText); } catch { /* not JSON */ }
      if (x.status >= 200 && x.status < 300 && body?.lutData) resolve(body);
      else reject(new Error(body?.error || (x.status === 401 ? "Log in to build a look." : `Couldn't build the look (${x.status === 200 ? "unexpected response" : x.status}). Try again.`)));
    };
    x.onerror = () => reject(new Error("Network error. Check your connection and try again."));
    x.send(form);
  });
}

function download(text: string, name: string) {
  track("first_export", { once: true });
  betaStep("export_lut");
  const blob = new Blob([text], { type: "text/plain" }), a = document.createElement("a");
  a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

export default function LookLab() {
  const { user } = useAuth();
  const tier = getUserTier(user);
  const buildSize = isGridSizeAllowed(tier, 33) ? 33 : 17;
  const [, navigate] = useLocation();

  const [mode, setMode] = useState<Mode>("refs");
  const [refs, setRefs] = useState<RefFile[]>([]);
  const [pair, setPair] = useState<{ before?: File; after?: File }>({});
  const [title, setTitle] = useState("");
  const [phase, setPhase] = useState<Phase>("setup");
  const [progress, setProgress] = useState({ label: "", upload: 0, started: 0 });
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [tests, setTests] = useState<TestPhoto[]>([]);
  const [active, setActive] = useState<string | null>(null);
  const [strength, setStrength] = useState(1);
  const [split, setSplit] = useState(0.5);
  const [saved, setSaved] = useState(false);
  const [now, setNow] = useState(Date.now());

  useEffect(() => () => refs.forEach(r => URL.revokeObjectURL(r.url)), []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (phase !== "building") return; const t = setInterval(() => setNow(Date.now()), 500); return () => clearInterval(t); }, [phase]);

  const addRefs = (files: FileList | File[]) => {
    const add = Array.from(files).filter(f => f.type.startsWith("image/") || isVideoFile(f)).slice(0, 30 - refs.length)
      .map(f => ({ id: uid(), file: f, url: URL.createObjectURL(f), kind: isVideoFile(f) ? "video" as const : "image" as const }));
    setRefs(r => [...r, ...add]);
  };
  const hasVideo = refs.some(r => r.kind === "video");
  const canBuild = mode === "refs" ? refs.length > 0 : !!(pair.before && pair.after);

  const build = async () => {
    setError(null); setPhase("building"); setSaved(false);
    const started = Date.now();
    setProgress({ label: "Uploading", upload: 0, started });
    try {
      let data: any, lutTitle = title.trim() || "Kinora Look";
      if (mode === "refs") {
        const form = new FormData();
        refs.forEach(r => form.append("references", r.file));
        form.append("gridSize", String(buildSize)); form.append("format", ".cube"); form.append("title", lutTitle);
        data = await post("/api/look-lab", form, f => setProgress(p => ({ ...p, upload: f, label: f < 1 ? "Uploading" : hasVideo ? "Sampling video frames and reading every pixel" : "Reading every pixel" })));
      } else {
        const form = new FormData();
        form.append("before", pair.before!); form.append("after", pair.after!);
        form.append("gridSize", String(buildSize)); form.append("format", ".cube"); form.append("intensity", "100"); form.append("precision", "10");
        data = await post("/api/generate-paired-lut", form, f => setProgress(p => ({ ...p, upload: f, label: f < 1 ? "Uploading" : "Matching the two frames" })));
        lutTitle = title.trim() || "Kinora Match";
      }
      const lut = cubeToLut(data.lutData, lutTitle);
      const samples: string[] = data.samples ?? (data.previewData ? [data.previewData] : []);
      setResult({ lut, title: lutTitle, traits: data.traits ?? [], samples, report: data.report, texture: data.texture, fidelity: data.fidelity?.meanDeltaE ?? data.fidelity?.mean });
      // Test photos: the pair's own "before" first, then built-in samples
      const initial: TestPhoto[] = [];
      if (mode === "pair" && pair.before) initial.push({ id: uid(), name: "Your before frame", src: pair.before });
      SAMPLE_TESTS.forEach(s => initial.push({ id: uid(), name: s.name, src: s.src }));
      setTests(t => [...t.filter(x => !SAMPLE_TESTS.some(s => s.name === x.name) && x.name !== "Your before frame"), ...initial]);
      setPhase("result");
      queryClient.invalidateQueries({ queryKey: ["/api/user"] });
    } catch (e) {
      setError((e as Error).message); setPhase("setup");
    }
  };

  // Decode and grade test photos whenever the look or strength changes
  useEffect(() => {
    if (!result) return;
    let cancelled = false;
    (async () => {
      for (const t of tests) {
        if (cancelled) return;
        try {
          const img = t.img ?? await decodeImage(t.src);
          const after = toDataUrl(applyLut(img, result.lut, strength));
          const before = t.before ?? toDataUrl(img);
          if (cancelled) return;
          setTests(ts => ts.map(x => (x.id === t.id ? { ...x, img, before, after } : x)));
        } catch { /* unreadable image: leave it out */ }
      }
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [result, strength, tests.length]);

  useEffect(() => { if (!active && tests.length) setActive(tests[0].id); }, [tests, active]);

  const addTests = (files: FileList | File[]) => {
    const add = Array.from(files).filter(f => f.type.startsWith("image/")).map(f => ({ id: uid(), name: f.name, src: f as Blob }));
    if (!add.length) return;
    setTests(t => [...add, ...t]); setActive(add[0].id);
  };

  const current = tests.find(t => t.id === active) ?? tests[0];

  const exportCube = (size: number) => {
    if (!result) return;
    const name = `${(result.title || "kinora-look").replace(/[^\w-]+/g, "_")}_${size}.cube`;
    download(writeCube(result.lut, size, strength, result.title), name);
  };

  const openInDevelop = async () => {
    if (!result) return;
    const tx = result.texture;
    const id = `looklab-${Date.now()}`;
    // Pictures that make the look recognisable on the Looks page: the photo you were
    // testing on, through the look, and the references it was matched from
    let thumb: string | undefined, refThumbs: string[] | undefined;
    try { const t = tests.find(x => x.id === active) ?? tests[0]; if (t?.after) thumb = await shrink(t.after); } catch { /* saved without a picture */ }
    try {
      const imgs = mode === "refs" ? refs.filter(r => r.kind === "image").slice(0, 3).map(r => r.file as Blob) : pair.after ? [pair.after] : [];
      if (imgs.length) refThumbs = await Promise.all(imgs.map(b => shrink(b, 160)));
    } catch { /* fine without references */ }
    await library.put({
      id, name: result.title, category: "Cinematic", created: Date.now(), thumb, refThumbs, origin: "looklab",
      params: { ...DEFAULT_PARAMS, look: "custom", lookStrength: 1, grain: tx?.grain ?? 0, grainSize: tx?.grainSize ?? 1, halation: 0, vignette: tx?.vignette ?? 0, softness: tx?.softness ?? 0 },
      custom: bakeStrength(result.lut, strength),
    });
    setSaved(true);
    navigate(`/looks?new=${encodeURIComponent(id)}`);
  };

  const reset = () => { setPhase("setup"); setResult(null); setError(null); setSaved(false); };

  return (
    <div className="looklab" data-testid="looklab">
      <header className="looklab-head">
        <div>
          <p className="looklab-eyebrow">Look Lab</p>
          <h2>Match a look</h2>
          <p className="looklab-sub">Give Kinora references you love: stills, film frames or a video. It learns how they're rendered (tone, colour, film texture) and builds a look you can try on your own photos and export to any editor.</p>
        </div>
      </header>

      {phase !== "result" && (
        <section className="looklab-card" aria-labelledby="ll-src">
          <h2 id="ll-src" className="sr-only">References</h2>
          <div className="looklab-tabs" role="tablist" aria-label="What to learn from">
            <button role="tab" aria-selected={mode === "refs"} className={mode === "refs" ? "on" : ""} onClick={() => setMode("refs")} data-testid="looklab-source-refs">
              <Images className="h-4 w-4" aria-hidden /> References
              <span>Stills, film frames or videos with the look</span>
            </button>
            <button role="tab" aria-selected={mode === "pair"} className={mode === "pair" ? "on" : ""} onClick={() => setMode("pair")} data-testid="looklab-source-pair">
              <SplitSquareHorizontal className="h-4 w-4" aria-hidden /> Before / after
              <span>The same shot, untouched and graded: the most exact match</span>
            </button>
          </div>

          {mode === "refs" ? (
            <>
              <label className="looklab-drop" onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); addRefs(e.dataTransfer.files); }}>
                <input type="file" accept="image/*,video/*,.mov,.mkv" multiple className="sr-only" onChange={e => { if (e.target.files) addRefs(e.target.files); e.target.value = ""; }} data-testid="looklab-files" />
                <Upload className="h-6 w-6" aria-hidden />
                <strong>Add references</strong>
                <span>Up to 30 images or videos. Mixed scenes are fine: Kinora learns the rendering, not what's in the frame. Letterbox bars, black frames and end cards are skipped.</span>
              </label>
              {refs.length > 0 && (
                <ul className="looklab-refs" aria-label="References">
                  {refs.map(r => (
                    <li key={r.id}>
                      {r.kind === "video" ? <video src={`${r.url}#t=0.5`} muted playsInline preload="metadata" /> : <img src={r.url} alt="" />}
                      <span className="tag">{r.kind === "video" && <Film className="h-3 w-3" aria-hidden />}<span className="nm">{r.file.name}</span></span>
                      <button type="button" aria-label={`Remove ${r.file.name}`} onClick={() => setRefs(x => x.filter(y => y.id !== r.id))}><X className="h-4 w-4" /></button>
                    </li>
                  ))}
                </ul>
              )}
              {hasVideo && tier === "free" && <p className="looklab-note">Reference videos need Plus or Pro. Images work on every plan.</p>}
            </>
          ) : (
            <div className="looklab-pair">
              {(["before", "after"] as const).map(k => (
                <label key={k} className="looklab-drop small">
                  <input type="file" accept="image/*" className="sr-only" data-testid={`looklab-pair-${k}`} onChange={e => { const f = e.target.files?.[0]; if (f) setPair(p => ({ ...p, [k]: f })); e.target.value = ""; }} />
                  {pair[k] ? <img src={URL.createObjectURL(pair[k]!)} alt="" /> : <ImagePlus className="h-6 w-6" aria-hidden />}
                  <strong>{k === "before" ? "Before (untouched)" : "After (graded)"}</strong>
                </label>
              ))}
            </div>
          )}

          <div className="looklab-row">
            <label className="looklab-field">
              <span>Look name</span>
              <input value={title} onChange={e => setTitle(e.target.value)} placeholder={mode === "refs" ? "e.g. Tokyo night" : "e.g. Client match"} maxLength={60} />
            </label>
            <button type="button" className="looklab-primary" disabled={!canBuild || phase === "building" || (hasVideo && tier === "free")} onClick={build} data-testid="looklab-build">
              {phase === "building" ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Wand2 className="h-4 w-4" aria-hidden />}
              {phase === "building" ? "Building…" : "Build look"}
            </button>
          </div>

          {phase === "building" && (
            <div className="looklab-progress" role="status" aria-live="polite">
              <div className="bar"><span style={{ width: `${Math.round((progress.upload < 1 ? progress.upload * 0.5 : 0.5 + Math.min(0.45, (now - progress.started) / 60000)) * 100)}%` }} /></div>
              <p>{progress.label}{progress.upload < 1 ? ` · ${Math.round(progress.upload * 100)}%` : "…"} <span>{Math.round((now - progress.started) / 1000)} s</span></p>
            </div>
          )}
          {error && <p className="looklab-error" role="alert">{error}</p>}
        </section>
      )}

      {phase === "result" && result && (
        <section className="looklab-result" data-testid="looklab-result" aria-label="Your look">
          <div className="looklab-viewer">
            <div className="looklab-stage">
            <div className="looklab-compare" style={{ ["--split" as string]: `${split * 100}%` }}>
              {current?.after ? (
                <>
                  <img src={current.after} alt={`${current.name} with the look`} />
                  <img src={current.before} alt={`${current.name} original`} className="before" />
                  <span className="lbl l">Before</span><span className="lbl r">After</span>
                  <input type="range" min={0} max={1} step={0.001} value={split} onChange={e => setSplit(+e.target.value)} aria-label="Before / after divider" className="divider" />
                </>
              ) : <div className="looklab-loading"><Loader2 className="h-5 w-5 animate-spin" aria-hidden /> Applying the look…</div>}
            </div>
            </div>
            <div className="looklab-strip" role="list" aria-label="Test photos">
              <label className="looklab-add" role="listitem" onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); addTests(e.dataTransfer.files); }}>
                <input type="file" accept="image/*" multiple className="sr-only" onChange={e => { if (e.target.files) addTests(e.target.files); e.target.value = ""; }} data-testid="looklab-test-add" />
                <Plus className="h-5 w-5" aria-hidden /><span>Your photos</span>
              </label>
              {tests.map(t => (
                <button key={t.id} type="button" role="listitem" className={t.id === current?.id ? "on" : ""} onClick={() => setActive(t.id)} aria-label={`Show ${t.name}`} data-testid="looklab-test">
                  {t.after ? <img src={t.after} alt="" /> : <span className="ph"><Loader2 className="h-4 w-4 animate-spin" aria-hidden /></span>}
                </button>
              ))}
            </div>
          </div>

          <aside className="looklab-side">
            <div>
              <p className="looklab-eyebrow">Your look</p>
              <h2>{result.title}</h2>
              {result.fidelity != null && <p className="looklab-sub">Matches your after frame within ΔE {result.fidelity.toFixed(1)} (under 2 is invisible).</p>}
            </div>
            <label className="looklab-field">
              <span>Strength <b>{Math.round(strength * 100)}%</b></span>
              <input type="range" className="lab-range" min={0} max={1} step={0.01} value={strength} onChange={e => setStrength(+e.target.value)} data-testid="looklab-strength" />
            </label>
            {result.traits.length > 0 && (
              <div>
                <p className="looklab-label">What Kinora learned</p>
                <ul className="looklab-traits">{result.traits.map(t => <li key={t}><Check className="h-3.5 w-3.5" aria-hidden />{t}</li>)}</ul>
              </div>
            )}
            {result.report && result.report.some(r => !r.used) && (
              <details className="looklab-skipped">
                <summary>{result.report.filter(r => r.used).length} of {result.report.length} references used</summary>
                <ul>{result.report.filter(r => !r.used).map((r, i) => <li key={i}>{r.name}: {r.reason}</li>)}</ul>
              </details>
            )}
            <div className="looklab-actions">
              <p className="looklab-label">Export as LUT (.cube)</p>
              <div className="pair">
                <button type="button" className="looklab-primary" onClick={() => exportCube(33)} data-testid="button-download">Download 33-point</button>
                <button type="button" className="looklab-secondary" onClick={() => exportCube(65)} disabled={!isGridSizeAllowed(tier, 65)} title={isGridSizeAllowed(tier, 65) ? "Mastering size for Resolve and Premiere" : "65-point needs the Pro plan"}>65-point</button>
              </div>
              <p className="looklab-note">For Rec.709 / sRGB footage: Resolve, Premiere, Final Cut, CapCut, LumaFusion. For camera log footage, open the look in Develop and export for your camera.</p>
              <button type="button" className="looklab-secondary wide" onClick={openInDevelop} data-testid="looklab-open-develop">{saved ? "Saved to My looks" : "Open in Develop"}</button>
              <button type="button" className="looklab-ghost" onClick={reset}><ArrowLeft className="h-4 w-4" aria-hidden /> Change references</button>
            </div>
          </aside>
        </section>
      )}
    </div>
  );
}
