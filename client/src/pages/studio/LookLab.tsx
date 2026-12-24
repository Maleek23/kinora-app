import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocation } from "wouter";
import { ArrowLeftRight, Check, Download, Film, ImagePlus, Images, Loader2, Plus, SplitSquareHorizontal, Upload, Wand2, X } from "lucide-react";
import { lookKey } from "@/lib/lab/looklib";
import { lookCode } from "@/pages/lab/develop/film";
import { useAuth } from "@/hooks/use-auth";
import { getUserTier, isGridSizeAllowed } from "@/lib/tier-utils";
import { queryClient } from "@/lib/queryClient";
import { library } from "@/lib/lab/gallery";
import { shrink } from "@/lib/lab/looklib";
import { DEFAULT_PARAMS } from "@/lib/lab/pipeline";
import { applyLut, bakeStrength, cubeToLut, decodeImage, toDataUrl, writeCube, type CustomLut } from "@/components/lut/lookPreview";
import { track } from "@/lib/analytics";
import { betaStep } from "@/lib/beta";
import { useDarkStatusBar } from "@/lib/native/statusbar";
import { REGIONS, DEFAULT_REGION_OPTIONS, combineRegions, measureRegions, regionMatch, type Region, type RegionProfile, type RegionSetting } from "@/lib/lab/regions";

/**
 * Look Lab (/studio): "make my footage look like these references".
 *  1. References: images and/or videos (or a before/after pair of the same shot)
 *  2. Build: honest progress (upload, then reading references)
 *  3. Try it: before/after on any photo you add, strength
 *  4. Export as LUT (.cube 33/65), or open the look in Develop
 *
 * From references, the try-it photos are also matched part by part (skin, hair,
 * sky, greenery, the rest; lib/lab/regions.ts). Quick shows one Amount; Control
 * shows each part. That step happens on the photo, so it's app-only: LUT files
 * and saved looks carry the overall colour.
 */

const REGION_LABEL: Record<Region, string> = { skin: "Skin", hair: "Hair", sky: "Sky", green: "Greenery", other: "Everything else" };
type RegionSettings = Record<Region, RegionSetting>;

/** The try-it render: the look, then (from references) each part matched, blended by Amount. */
function gradePhoto(img: ImageData, lut: CustomLut, amount: number, ref: RegionProfile | null, regions: RegionSettings): ImageData {
  if (!ref) return applyLut(img, lut, amount);
  const base = applyLut(img, lut, 1);
  return new ImageData(regionMatch(img, base, ref, { amount, regions }), img.width, img.height);
}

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
  useDarkStatusBar();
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
  // Part-by-part matching (from references only): the references' parts, which panel shows, each part's setting
  const [regionRef, setRegionRef] = useState<RegionProfile | null>(null);
  const [view, setView] = useState<"quick" | "control">("quick");
  const [regions, setRegions] = useState<RegionSettings>(DEFAULT_REGION_OPTIONS.regions);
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
  const pairUrls = useMemo(() => ({ before: pair.before ? URL.createObjectURL(pair.before) : undefined, after: pair.after ? URL.createObjectURL(pair.after) : undefined }), [pair]);
  useEffect(() => () => { if (pairUrls.before) URL.revokeObjectURL(pairUrls.before); if (pairUrls.after) URL.revokeObjectURL(pairUrls.after); }, [pairUrls]);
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
      // From references: measure their parts on this device (nothing more is uploaded)
      let parts: RegionProfile | null = null;
      if (mode === "refs") {
        try {
          const imgs = await Promise.all(refs.filter(r => r.kind === "image").slice(0, 8).map(r => decodeImage(r.file, 640)));
          const p = imgs.length ? combineRegions(imgs.map(measureRegions)) : null;
          parts = p && Object.keys(p).length ? p : null;
        } catch { parts = null; }
      }
      setRegionRef(parts); setRegions(DEFAULT_REGION_OPTIONS.regions); setView("quick");
      setStrength(parts ? DEFAULT_REGION_OPTIONS.amount : 1);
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

  // Decode and grade test photos whenever the look, Amount or a part's setting changes
  useEffect(() => {
    if (!result) return;
    let cancelled = false;
    const run = async () => {
      for (const t of tests) {
        if (cancelled) return;
        try {
          const img = t.img ?? await decodeImage(t.src);
          const after = toDataUrl(gradePhoto(img, result.lut, strength, regionRef, regions));
          const before = t.before ?? toDataUrl(img);
          if (cancelled) return;
          setTests(ts => ts.map(x => (x.id === t.id ? { ...x, img, before, after } : x)));
        } catch { /* unreadable image: leave it out */ }
      }
    };
    // Part-by-part matching takes a moment per photo: wait for the slider to settle
    const timer = setTimeout(run, regionRef ? 140 : 0);
    return () => { cancelled = true; clearTimeout(timer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [result, strength, tests.length, regionRef, regions]);

  useEffect(() => { if (!active && tests.length) setActive(tests[0].id); }, [tests, active]);

  const addTests = (files: FileList | File[]) => {
    const add = Array.from(files).filter(f => f.type.startsWith("image/")).map(f => ({ id: uid(), name: f.name, src: f as Blob }));
    if (!add.length) return;
    setTests(t => [...add, ...t]); setActive(add[0].id);
  };

  const current = tests.find(t => t.id === active) ?? tests[0];
  // How much of the photo on screen each part covers (for Control)
  const shares = useMemo(() => (current?.img && regionRef ? measureRegions(current.img) : null), [current?.img, regionRef]);
  const setRegion = (r: Region, v: Partial<RegionSetting>) => setRegions(s => ({ ...s, [r]: { ...s[r], ...v } }));

  // The photo on screen, matched at full size, as a JPEG
  const [savingPhoto, setSavingPhoto] = useState(false);
  const savePhoto = async () => {
    if (!result || !current) return;
    setSavingPhoto(true);
    try {
      const img = await decodeImage(current.src, 4096);
      const url = toDataUrl(gradePhoto(img, result.lut, strength, regionRef, regions), 0.92);
      const a = document.createElement("a");
      a.href = url; a.download = `${current.name.replace(/\.[^.]+$/, "").replace(/[^\w-]+/g, "_")}_${(result.title || "kinora").replace(/[^\w-]+/g, "_")}.jpg`;
      document.body.appendChild(a); a.click(); a.remove();
      track("first_export", { once: true });
    } finally { setSavingPhoto(false); }
  };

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
    setTimeout(() => navigate(`/look/${encodeURIComponent(lookKey.saved(id))}`), 450);
  };

  const reset = () => { setPhase("setup"); setResult(null); setError(null); setSaved(false); setRegionRef(null); };

  // L4: a focused task, full screen with no tab bar
  useEffect(() => {
    document.body.dataset.focusTool = "1";
    return () => { delete document.body.dataset.focusTool; };
  }, []);

  const step = phase === "setup" ? 1 : phase === "building" ? 2 : 3;
  const rootRef = useRef<HTMLDivElement>(null);
  useEffect(() => { rootRef.current?.scrollTo({ top: 0 }); }, [step]);
  const cancel = () => (history.length > 1 ? history.back() : navigate("/library?s=looks"));
  const firstRef = mode === "refs" ? refs.find(r => r.kind === "image")?.url : pair.after ? pairUrls.after : undefined;
  const reading = useRefReading(firstRef ?? null);
  const elapsed = Math.max(0, (now - progress.started) / 1000);
  const pct = Math.round((progress.upload < 1 ? progress.upload * 0.5 : 0.5 + Math.min(0.45, elapsed / 60)) * 100);
  const phaseK = progress.upload < 1 ? 0 : Math.min(3, 1 + Math.floor(elapsed / 6));

  return (
    <div className="ll" ref={rootRef} data-testid="looklab">
      <div className="ll-bd" aria-hidden="true">{(current?.after || firstRef) && <img src={current?.after ?? firstRef} alt="" />}</div>
      <div className="ll-sc">
        <header className="ll-head">
          <button type="button" className="ll-text" onClick={cancel} data-testid="looklab-cancel">{phase === "result" ? "Close" : "Cancel"}</button>
          <div className="ll-ttl"><b>Look Lab</b><span>Match a look</span></div>
          <span className="ll-lcd" aria-label={`Step ${step} of 3`}><i>STEP</i><b>{step}/3</b></span>
        </header>
        <div className="ll-steps" aria-hidden="true">{[1, 2, 3].map(k => <span key={k} className={k <= step ? "on" : ""} />)}</div>

        {phase === "setup" && (
          <section className="ll-body" aria-labelledby="ll-h">
            <div>
              <p className="ll-eb">Look Lab</p>
              <h1 id="ll-h" className="dk-serif ll-h1">Match a <em>look</em></h1>
              <p className="ll-lede">Give Kinora references you love: stills, film frames or a video. It learns how they're rendered (tone, colour, film texture) and builds a look you can try on your own photos and export to any editor.</p>
            </div>

            <div className="ll-seg" role="tablist" aria-label="What to learn from">
              <button role="tab" type="button" aria-selected={mode === "refs"} onClick={() => setMode("refs")} data-testid="looklab-source-refs">
                <Images aria-hidden /><b>References</b><span>Stills, frames or videos</span>
              </button>
              <button role="tab" type="button" aria-selected={mode === "pair"} onClick={() => setMode("pair")} data-testid="looklab-source-pair">
                <SplitSquareHorizontal aria-hidden /><b>Before / after</b><span>Same shot, most exact</span>
              </button>
            </div>

            <p className="ll-flabel">1 · {mode === "refs" ? "Add references" : "Add the two frames"}</p>
            {mode === "refs" ? (
              <>
                <label className="ll-drop" onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); addRefs(e.dataTransfer.files); }}>
                  <input type="file" accept="image/*,video/*,.mov,.mkv" multiple className="sr-only" onChange={e => { if (e.target.files) addRefs(e.target.files); e.target.value = ""; }} data-testid="looklab-files" />
                  <span className="ll-ic"><Upload aria-hidden /></span>
                  <span className="min-w-0"><b>{refs.length ? "Add more" : "Choose references"}</b><small>Up to 30 images or videos. Mixed scenes are fine: Kinora learns the rendering, not what's in the frame.</small></span>
                </label>
                {refs.length > 0 && (
                  <ul className="ll-refs" aria-label="References">
                    {refs.map(r => (
                      <li key={r.id}>
                        {r.kind === "video" ? <video src={`${r.url}#t=0.5`} muted playsInline preload="metadata" /> : <img src={r.url} alt="" />}
                        {r.kind === "video" && <span className="dk-code ll-vtag"><Film aria-hidden /> Video</span>}
                        <button type="button" aria-label={`Remove ${r.file.name}`} onClick={() => setRefs(x => x.filter(y => y.id !== r.id))}><X aria-hidden /></button>
                      </li>
                    ))}
                  </ul>
                )}
                {hasVideo && tier === "free" && <p className="ll-note">Reference videos need Plus or Pro. Images work on every plan.</p>}
              </>
            ) : (
              <div className="ll-pair">
                {(["before", "after"] as const).map(k => (
                  <label key={k} className="ll-pairbox">
                    <input type="file" accept="image/*" className="sr-only" data-testid={`looklab-pair-${k}`} onChange={e => { const f = e.target.files?.[0]; if (f) setPair(p => ({ ...p, [k]: f })); e.target.value = ""; }} />
                    {pair[k] ? <img src={pairUrls[k]} alt="" /> : <ImagePlus aria-hidden />}
                    <span className="dk-code">{k === "before" ? "Before · untouched" : "After · graded"}</span>
                  </label>
                ))}
              </div>
            )}

            <label className="ll-field">
              <span className="ll-flabel">2 · Name it</span>
              <input className="ll-in" value={title} onChange={e => setTitle(e.target.value)} placeholder={mode === "refs" ? "e.g. Tokyo night" : "e.g. Client match"} maxLength={60} />
            </label>
            {error && <p className="ll-error" role="alert">{error}</p>}
            <button type="button" className="ll-amber" disabled={!canBuild || (hasVideo && tier === "free")} onClick={build} data-testid="looklab-build">
              <Wand2 aria-hidden /> {mode === "refs" ? "Analyze references" : "Match the frames"}
            </button>
            <p className="ll-fine">Look Lab is the one place Kinora uploads: the references you choose go to Kinora's server to build the look. They're read in memory and aren't saved to your account. Everything else stays on this device.</p>
          </section>
        )}

        {phase === "building" && (
          <section className="ll-body" aria-label="Analyzing" role="status" aria-live="polite">
            <p className="ll-flabel">2 · Analyzing</p>
            <div className="ll-anal">
              <div className="ll-refimg">{firstRef ? <img src={firstRef} alt="Reference" /> : <span className="ll-noimg"><Film aria-hidden /></span>}<span className="ll-scan" aria-hidden="true" /></div>
              <div className="ll-lcdp">
                <div className="ll-lr"><span>{["UPLOADING", "READING PIXELS", "HUE FAMILIES", "BUILDING LUT"][phaseK]}</span><span><b>{String(Math.min(99, pct)).padStart(2, "0")}</b><i>%</i></span></div>
                <ul className="ll-phase">{["UPLOAD", "CIELAB", "HUE FAMILIES", "TONE + LUT"].map((t, k) => <li key={t} className={k <= phaseK ? "on" : ""}>{t}</li>)}</ul>
                <p className="ll-time">{progress.label}{progress.upload < 1 ? ` · ${Math.round(progress.upload * 100)}%` : "…"} · {Math.round(elapsed)} s</p>
              </div>
            </div>
            {reading && (
              <>
                <div className="ll-lcdp">
                  <div className="ll-lr"><span>PALETTE</span><i>MEASURED · {reading.palette.length}</i></div>
                  <div className="ll-pal">{reading.palette.map(c => <span key={c} style={{ background: c }} />)}</div>
                  <div className="ll-pal ll-palh">{reading.palette.map(c => <i key={c}>{c.slice(1).toUpperCase()}</i>)}</div>
                </div>
                <div className="ll-lcdp">
                  <div className="ll-lr"><span>TONE CURVE</span><i>REFERENCE LIGHTNESS BY QUANTILE</i></div>
                  <svg className="ll-curve" viewBox="0 0 200 92" preserveAspectRatio="none" aria-label="Tone curve of the reference">
                    <path className="gd" d="M0 23H200M0 46H200M0 69H200M50 0V92M100 0V92M150 0V92" /><path className="id" d="M0 92L200 0" />
                    <path className="cv" d={"M" + reading.curve.map((y, k) => `${k * 10} ${(92 - y * 92).toFixed(1)}`).join("L")} />
                  </svg>
                </div>
                <p className="ll-fine">Palette and tone curve are measured from your first reference on this device. The look itself is built on Kinora's server.</p>
              </>
            )}
          </section>
        )}

        {phase === "result" && result && (
          <section className="ll-body" data-testid="looklab-result" aria-label="Your look">
            <p className="ll-flabel">3 · Try it on a photo</p>
            <div className="ll-chips" role="list" aria-label="Test photos">
              <label className="ll-chip ll-add" role="listitem" onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); addTests(e.dataTransfer.files); }}>
                <input type="file" accept="image/*" multiple className="sr-only" onChange={e => { if (e.target.files) addTests(e.target.files); e.target.value = ""; }} data-testid="looklab-test-add" />
                <Plus aria-hidden /> Your photo
              </label>
              {tests.map(t => (
                <button key={t.id} type="button" role="listitem" className="ll-chip" aria-pressed={t.id === current?.id} onClick={() => setActive(t.id)} aria-label={`Show ${t.name}`} data-testid="looklab-test">
                  {t.after ? <img src={t.after} alt="" /> : <span className="ll-chip-ph"><Loader2 className="animate-spin" aria-hidden /></span>}
                  <span>{t.name}</span>
                </button>
              ))}
            </div>
            <div className="kob-ba ll-ba" style={{ "--v": `${split * 100}%` } as React.CSSProperties}>
              {current?.after ? (
                <>
                  <img className="kob-ba-raw" src={current.before} alt={`${current.name} original`} draggable={false} />
                  <img className="kob-ba-g" src={current.after} alt={`${current.name} with the look`} draggable={false} />
                  <span className="dk-code kob-ba-tag is-l">Before</span><span className="dk-code kob-ba-tag is-r">{lookCode(result.title)}</span>
                  <span className="kob-ba-line"><span className="kob-ba-knob"><ArrowLeftRight aria-hidden /></span></span>
                  <input type="range" min={0} max={1} step={0.001} value={split} onChange={e => setSplit(+e.target.value)} aria-label="Before and after split" />
                </>
              ) : <div className="ll-loading"><Loader2 className="animate-spin" aria-hidden /> Applying the look…</div>}
            </div>
            {result.fidelity != null && <p className="ll-hint">Matches your after frame within ΔE {result.fidelity.toFixed(1)} (under 2 is invisible).</p>}

            <label className="ll-field">
              <span className="ll-flabel">Look name</span>
              <input className="ll-in ll-ser" value={result.title} maxLength={60} onChange={e => setResult(r => (r ? { ...r, title: e.target.value } : r))} data-testid="looklab-name" />
            </label>
            {regionRef && (
              <div className="ll-mode" role="tablist" aria-label="How much to show">
                <button type="button" role="tab" aria-selected={view === "quick"} onClick={() => setView("quick")} data-testid="looklab-quick">Quick</button>
                <button type="button" role="tab" aria-selected={view === "control"} onClick={() => setView("control")} data-testid="looklab-control">Control</button>
              </div>
            )}
            <label className="ll-field">
              <span className="ll-flabel ll-flex">{regionRef ? "Amount" : "Strength"} <b>{Math.round(strength * 100)}%</b></span>
              <input type="range" className="ll-range" min={0} max={1} step={0.01} value={strength} onChange={e => setStrength(+e.target.value)} data-testid="looklab-strength" />
            </label>
            {regionRef && view === "quick" && (
              <p className="ll-hint">Skin, hair, sky and greenery are matched separately, so the look comes close without copying the references' skin tone or hair colour. It's an approximate match.</p>
            )}
            {regionRef && view === "control" && (
              <div className="ll-regions" data-testid="looklab-regions">
                {REGIONS.map(r => {
                  const inRef = !!regionRef[r], share = shares?.[r]?.share ?? 0, here = share > 0;
                  const usable = inRef && here, s = regions[r];
                  return (
                    <div key={r} className={`ll-region ${usable ? "" : "is-off"}`} data-testid={`looklab-region-${r}`}>
                      <div className="ll-region-top">
                        <span className="ll-region-name">{REGION_LABEL[r]}</span>
                        <span className="ll-region-share">{!inRef ? "Not in the references" : !here ? "Not in this photo" : `${Math.round(share * 100)}% of this photo`}</span>
                        {usable && <button type="button" className="ll-toggle" aria-pressed={s.on} onClick={() => setRegion(r, { on: !s.on })} aria-label={`Match ${REGION_LABEL[r].toLowerCase()}`}>{s.on ? "On" : "Off"}</button>}
                      </div>
                      {usable && s.on && (
                        <input type="range" className="ll-range" min={0} max={1} step={0.05} value={s.strength} onChange={e => setRegion(r, { strength: +e.target.value })} aria-label={`${REGION_LABEL[r]} strength`} />
                      )}
                    </div>
                  );
                })}
                <p className="ll-hint">Off keeps that part as it was in your photo.</p>
              </div>
            )}
            {result.traits.length > 0 && (
              <div className="ll-lcdp">
                <div className="ll-lr"><span>WHAT KINORA LEARNED</span></div>
                <ul className="ll-traits">{result.traits.map(t => <li key={t}><Check aria-hidden />{t}</li>)}</ul>
              </div>
            )}
            {result.report && result.report.some(r => !r.used) && (
              <details className="ll-skipped">
                <summary>{result.report.filter(r => r.used).length} of {result.report.length} references used</summary>
                <ul>{result.report.filter(r => !r.used).map((r, i) => <li key={i}>{r.name}: {r.reason}</li>)}</ul>
              </details>
            )}

            {current?.after && (
              <button type="button" className="ll-ghost ll-savephoto" onClick={savePhoto} disabled={savingPhoto} data-testid="looklab-save-photo">
                {savingPhoto ? <Loader2 className="animate-spin" aria-hidden /> : <Download aria-hidden />} Save this photo
              </button>
            )}
            <div className="ll-buy">
              <button type="button" className="ll-ghost" onClick={reset}>Start over</button>
              <button type="button" className={`ll-amber ${saved ? "is-done" : ""}`} onClick={openInDevelop} disabled={!result.title.trim()} data-testid="looklab-open-develop">
                {saved ? <><Check aria-hidden /> Saved</> : "Save to My looks"}
              </button>
            </div>
            <div className="ll-lcdp">
              <div className="ll-lr"><span>EXPORT AS LUT</span><i>.CUBE · REC.709 / SRGB</i></div>
              <div className="ll-exp">
                <button type="button" onClick={() => exportCube(33)} data-testid="button-download"><Download aria-hidden /> 33-point</button>
                <button type="button" onClick={() => exportCube(65)} disabled={!isGridSizeAllowed(tier, 65)} title={isGridSizeAllowed(tier, 65) ? "Mastering size for Resolve and Premiere" : "65-point needs the Pro plan"}><Download aria-hidden /> 65-point{!isGridSizeAllowed(tier, 65) && <span className="ll-pro">Pro</span>}</button>
              </div>
              {regionRef && <p className="ll-time" data-testid="looklab-app-only">LUT files and saved looks carry the overall colour only. Matching skin, hair and sky separately happens on photos in Kinora.</p>}
              <p className="ll-time">For camera log footage (Apple Log, D-Log M, S-Log3), save the look and use Get the LUT on its page.</p>
            </div>
          </section>
        )}
      </div>
    </div>
  );
}

/**
 * What the first reference looks like, measured on this device for the
 * "Analyzing" screen: a five-colour palette (k-means in RGB) and its lightness
 * by quantile. Only for display; the look is built on the server.
 */
function useRefReading(src: string | null): { palette: string[]; curve: number[] } | null {
  const [out, setOut] = useState<{ palette: string[]; curve: number[] } | null>(null);
  useEffect(() => {
    if (!src) { setOut(null); return; }
    let alive = true;
    const img = new Image();
    img.onload = () => {
      if (!alive) return;
      const W = 64, H = Math.max(1, Math.round(64 * img.naturalHeight / Math.max(1, img.naturalWidth)));
      const c = document.createElement("canvas"); c.width = W; c.height = H;
      const g = c.getContext("2d", { willReadFrequently: true }); if (!g) return;
      g.drawImage(img, 0, 0, W, H);
      const d = g.getImageData(0, 0, W, H).data;
      const px: [number, number, number][] = [], L: number[] = [];
      for (let i = 0; i < d.length; i += 4) { px.push([d[i], d[i + 1], d[i + 2]]); L.push((0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]) / 255); }
      L.sort((a, b) => a - b);
      const curve = Array.from({ length: 21 }, (_, k) => L[Math.min(L.length - 1, Math.round((k / 20) * (L.length - 1)))]);
      // k-means, seeded across lightness so the palette runs dark to light
      const byL = [...px].sort((a, b) => a[0] + a[1] + a[2] - (b[0] + b[1] + b[2]));
      let cs = [0.08, 0.3, 0.5, 0.7, 0.92].map(q => [...byL[Math.floor(q * (byL.length - 1))]] as [number, number, number]);
      for (let it = 0; it < 8; it++) {
        const sum = cs.map(() => [0, 0, 0, 0]);
        for (const p of px) {
          let bi = 0, bd = Infinity;
          cs.forEach((cc, j) => { const dd = (p[0] - cc[0]) ** 2 + (p[1] - cc[1]) ** 2 + (p[2] - cc[2]) ** 2; if (dd < bd) { bd = dd; bi = j; } });
          const s = sum[bi]; s[0] += p[0]; s[1] += p[1]; s[2] += p[2]; s[3]++;
        }
        cs = cs.map((cc, j) => (sum[j][3] ? [sum[j][0] / sum[j][3], sum[j][1] / sum[j][3], sum[j][2] / sum[j][3]] : cc) as [number, number, number]);
      }
      const hex = (v: number) => Math.round(v).toString(16).padStart(2, "0");
      const palette = [...new Set(cs.sort((a, b) => a[0] + a[1] + a[2] - (b[0] + b[1] + b[2])).map(cc => `#${hex(cc[0])}${hex(cc[1])}${hex(cc[2])}`))];
      setOut({ palette, curve });
    };
    img.src = src;
    return () => { alive = false; };
  }, [src]);
  return out;
}
