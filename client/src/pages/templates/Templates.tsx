import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "wouter";
import { Check, Download, ImagePlus, Loader2, Play, Share2, Sparkles, Video } from "lucide-react";
import { TEMPLATES, type Template } from "@/lib/lab/templates";
import { lookName, makeTemplate, previewPictures, useTemplatePreview, type TemplatePhoto } from "@/lib/lab/templaterender";
import { drawVideoFrame, posterTime, videoSeconds, type TemplateResult } from "@/lib/lab/templatevideo";
import { gallery, type GalleryItem } from "@/lib/lab/gallery";

/** "4 photos", "2–9 photos", "1–6 clips". */
function countLabel(t: Template): string {
  const [a, b] = t.photos, what = t.clips ? "clip" : "photo";
  return a === b ? `${a} ${what}${a > 1 ? "s" : ""}` : `${a}–${b} ${what}s`;
}

/**
 * Templates (/templates): finished posts made from your photos or clips. The
 * list shows each template on sample photos; a template's page takes yours (from
 * the Library or files), develops them in the look and lays them out or cuts
 * them into a video. Nothing uploads.
 */
export function TemplatesList() {
  useEffect(() => { document.title = "Templates · Kinora"; }, []);
  return (
    <div className="tpl" data-testid="templates">
      <p className="tpl-lede">Tap one, pick your photos or clips, and Kinora makes the post.</p>
      <h2 className="tpl-group">Videos</h2>
      <div className="tpl-grid">{TEMPLATES.filter(t => t.video).map(t => <TemplateCard key={t.id} t={t} />)}</div>
      <h2 className="tpl-group">Photos</h2>
      <div className="tpl-grid">{TEMPLATES.filter(t => !t.video).map(t => <TemplateCard key={t.id} t={t} />)}</div>
    </div>
  );
}

export function TemplateCard({ t, compact }: { t: Template; compact?: boolean }) {
  const url = useTemplatePreview(t);
  return (
    <Link href={`/templates/${t.id}`} className={`tpl-card dk-glass ${compact ? "is-compact" : ""}`} data-testid={`template-${t.id}`}>
      <span className="tpl-thumb" style={{ aspectRatio: `${t.size.w} / ${t.size.h}` }}>
        {url ? <img src={url} alt="" /> : <i className="kob-dev" />}
        {t.video && <span className="tpl-play"><Play aria-label="Video" /></span>}
      </span>
      <span className="tpl-card-body">
        <b>{t.name}</b>
        <small>{t.format} · {countLabel(t)}</small>
        {!compact && <span className="tpl-blurb">{t.blurb}</span>}
      </span>
    </Link>
  );
}

/** A video template playing on its sample photos. Holds one still frame when the person prefers less motion. */
function VideoPreview({ t, look }: { t: Template; look: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let raf = 0, live = true;
    setReady(false);
    previewPictures(t, look).then(p => {
      const c = ref.current;
      if (!live || !c) return;
      const ctx = c.getContext("2d")!, n = p.graded.length, len = videoSeconds(t, n), t0 = performance.now();
      const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      setReady(true);
      const tick = () => {
        if (!live) return;
        drawVideoFrame(t, ctx, c.width, c.height, still ? posterTime(t, n) : ((performance.now() - t0) / 1000) % len, p);
        if (!still) raf = requestAnimationFrame(tick);
      };
      tick();
    }).catch(() => {});
    return () => { live = false; cancelAnimationFrame(raf); };
  }, [t, look]);
  return <>{!ready && <i className="kob-dev" />}<canvas ref={ref} width={540} height={960} role="img" aria-label={`${t.name}, example`} /></>;
}

/** A still from a video clip, for the picker. */
function ClipThumb({ src }: { src?: string }) {
  return <video src={src ? `${src}#t=0.1` : undefined} muted playsInline preload="metadata" aria-hidden />;
}

const uid = () => Math.random().toString(36).slice(2, 10);

export function TemplateUse({ id }: { id: string }) {
  const t = TEMPLATES.find(x => x.id === id) ?? null;
  const [look, setLook] = useState(t?.look ?? "");
  const [library, setLibrary] = useState<GalleryItem[]>([]);
  const [files, setFiles] = useState<TemplatePhoto[]>([]);
  const [picked, setPicked] = useState<string[]>([]);
  const [caption, setCaption] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [result, setResult] = useState<(TemplateResult & { url: string }) | null>(null);
  const [error, setError] = useState<string | null>(null);
  const preview = useTemplatePreview(t?.video ? null : t, look);
  const topRef = useRef<HTMLDivElement>(null);
  const stop = useRef<AbortController | null>(null);
  const kind = t?.clips ? "video/" : "image/";

  useEffect(() => { gallery.list().then(l => setLibrary(l.filter(i => i.blob.type.startsWith(kind)).slice(0, 30))).catch(() => {}); }, [kind]);
  useEffect(() => () => stop.current?.abort(), []); // leaving the page stops the work
  useEffect(() => { if (t) document.title = `${t.name} · Kinora`; }, [t]);
  useEffect(() => () => { if (result) URL.revokeObjectURL(result.url); }, [result]);
  const thumbs = useMemo(() => {
    const m = new Map<string, string>();
    for (const i of library) m.set(i.id, URL.createObjectURL(i.blob));
    for (const f of files) m.set(f.id, URL.createObjectURL(f.blob));
    return m;
  }, [library, files]);
  useEffect(() => () => thumbs.forEach(u => URL.revokeObjectURL(u)), [thumbs]);

  if (!t) {
    return (
      <div className="tpl"><p className="tpl-lede">That template doesn't exist.</p><Link href="/templates" className="dk-btn-amber">All templates</Link></div>
    );
  }
  const [min, max] = t.photos;
  const toggle = (pid: string) => {
    setResult(null);
    setPicked(p => (p.includes(pid) ? p.filter(x => x !== pid) : max === 1 ? [pid] : p.length >= max ? p : [...p, pid]));
  };
  const addFiles = (list: FileList) => {
    const add = Array.from(list).filter(f => f.type.startsWith(kind)).map(f => ({ id: `f-${uid()}`, name: f.name, blob: f as Blob }));
    if (!add.length) { setError(t.clips ? "This template takes video clips." : "This template takes photos."); return; }
    setError(null);
    setFiles(fs => [...add, ...fs]);
    setResult(null);
    setPicked(p => (max === 1 ? [add[0].id] : [...p, ...add.map(a => a.id)].slice(0, max)));
  };
  const photoFor = (pid: string): TemplatePhoto | null => {
    const f = files.find(x => x.id === pid);
    if (f) return f;
    const g = library.find(x => x.id === pid);
    return g ? { id: g.id, name: g.name, blob: g.blob, params: g.params } : null;
  };

  const make = async () => {
    const photos = picked.map(photoFor).filter((p): p is TemplatePhoto => !!p);
    if (photos.length < min) return;
    setError(null); setResult(null);
    const ctl = stop.current = new AbortController();
    try {
      const r = await makeTemplate(t, look, photos, caption, setBusy, ctl.signal);
      if (ctl.signal.aborted) return;
      setResult({ ...r, url: URL.createObjectURL(r.blob) });
      topRef.current?.scrollIntoView({ block: "start", behavior: "smooth" });
    } catch (e) {
      if ((e as DOMException)?.name !== "AbortError") setError((e as Error).message || "Couldn't make it. Try again.");
    } finally { setBusy(null); }
  };
  const fileName = `${t.id}_${look}_kinora.${result?.ext ?? "jpg"}`;
  const save = () => {
    if (!result) return;
    const a = document.createElement("a"); a.href = result.url; a.download = fileName; document.body.appendChild(a); a.click(); a.remove();
  };
  const file = result ? new File([result.blob], fileName, { type: result.blob.type }) : null;
  const canShare = !!file && !!navigator.canShare?.({ files: [file] });
  const share = async () => {
    if (!file) return;
    try { await navigator.share({ files: [file], title: t.name }); } catch (e) { if ((e as DOMException)?.name !== "AbortError") save(); }
  };

  const looks = [t.look, ...t.alsoLooks];
  const ready = picked.length >= min;
  return (
    <div className="tpl tpl-use" ref={topRef} data-testid="template-use">
      <header className="tpl-head">
        <h1 className="tpl-title">{t.name}</h1>
        <p className="tpl-lede">{t.blurb}</p>
      </header>

      <figure className="tpl-stage" style={{ aspectRatio: `${t.size.w} / ${t.size.h}`, "--tp-ar": t.size.w / t.size.h } as React.CSSProperties}>
        {result && result.ext !== "jpg" ? <video src={result.url} controls autoPlay loop muted={!t.clips} playsInline aria-label={`${t.name} made with your ${t.clips ? "clips" : "photos"}`} data-testid="template-result" />
          : result ? <img src={result.url} alt={`${t.name} made with your photos`} data-testid="template-result" />
          : t.video ? <VideoPreview t={t} look={look} />
          : preview ? <img src={preview} alt={`${t.name}, example`} /> : <i className="kob-dev" />}
        {!result && <figcaption className="dk-code">Example</figcaption>}
      </figure>

      {result ? (
        <div className="tpl-actions">
          {canShare && <button type="button" className="dk-btn-amber tpl-btn" onClick={share} data-testid="template-share"><Share2 aria-hidden /> Share</button>}
          <button type="button" className={canShare ? "tpl-ghost tpl-btn" : "dk-btn-amber tpl-btn"} onClick={save} data-testid="template-save"><Download aria-hidden /> Save</button>
          <button type="button" className="tpl-ghost tpl-btn" onClick={() => setResult(null)}>Change {t.clips ? "clips" : "photos"} or look</button>
          {result.notice && <p className="tpl-fine">{result.notice}</p>}
          {t.video && !t.clips && <p className="tpl-fine">This video has no sound: add a track when you post it.</p>}
        </div>
      ) : (
        <>
          <section className="tpl-sec" aria-label="Look">
            <h2 className="tpl-h">Look</h2>
            <div className="tpl-chips" role="radiogroup" aria-label="Look">
              {looks.map(l => (
                <button key={l} type="button" role="radio" aria-checked={look === l} className="tpl-chip" onClick={() => { setLook(l); setResult(null); }}>{lookName(l)}</button>
              ))}
            </div>
          </section>

          <section className="tpl-sec" aria-label={t.clips ? "Your clips" : "Your photos"}>
            <h2 className="tpl-h">{t.clips ? "Your clips" : "Your photos"} <span>{picked.length} of {min === max ? min : `${min}–${max}`}</span></h2>
            <div className="tpl-pick">
              <label className="tpl-add">
                <input type="file" accept={`${kind}*`} multiple={max > 1} className="sr-only" onChange={e => { if (e.target.files) addFiles(e.target.files); e.target.value = ""; }} data-testid="template-files" />
                {t.clips ? <Video aria-hidden /> : <ImagePlus aria-hidden />} From files
              </label>
              {[...files.map(f => f.id), ...library.map(l => l.id)].map(pid => {
                const n = picked.indexOf(pid);
                return (
                  <button key={pid} type="button" className="tpl-ph" aria-pressed={n >= 0} onClick={() => toggle(pid)} data-testid="template-photo">
                    {t.clips ? <ClipThumb src={thumbs.get(pid)} /> : <img src={thumbs.get(pid)} alt="" />}
                    {n >= 0 && <span className="tpl-n">{max > 1 ? n + 1 : <Check aria-hidden />}</span>}
                  </button>
                );
              })}
            </div>
            {!library.length && !files.length && <p className="tpl-fine">{t.clips ? "No clips in your Library yet: add some from your files." : "Your Library is empty: add photos from your files."}</p>}
          </section>

          {t.caption && (
            <label className="tpl-sec">
              <span className="tpl-h">{t.layout === "instant" ? "Caption" : "Text"}</span>
              <input className="tpl-in" value={caption} maxLength={t.caption.max} placeholder={t.caption.hint} onChange={e => setCaption(e.target.value)} data-testid="template-caption" />
            </label>
          )}

          {error && <p className="tpl-error" role="alert">{error}</p>}
          <button type="button" className="dk-btn-amber tpl-make" disabled={!ready || !!busy} onClick={make} data-testid="template-make">
            {busy ? <><Loader2 className="animate-spin" aria-hidden /> {busy}</> : <><Sparkles aria-hidden /> {ready ? "Make it" : `Pick ${min - picked.length} more ${t.clips ? "clip" : "photo"}${min - picked.length > 1 ? "s" : ""}`}</>}
          </button>
          {busy && t.video && <button type="button" className="tpl-ghost tpl-btn" onClick={() => stop.current?.abort()} data-testid="template-cancel">Cancel</button>}
          <p className="tpl-fine">{t.clips ? "Uses up to 20 seconds in all, with your clips' own sound. Made on this device: nothing uploads." : t.video ? "Made on this device with the full film engine. Nothing uploads." : "Developed on this device with the full film engine. Nothing uploads."}</p>
        </>
      )}
    </div>
  );
}
