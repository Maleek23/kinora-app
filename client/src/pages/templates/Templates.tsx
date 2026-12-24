import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "wouter";
import { Check, Download, ImagePlus, Loader2, Share2, Sparkles } from "lucide-react";
import { TEMPLATES, type Template } from "@/lib/lab/templates";
import { lookName, makeTemplate, useTemplatePreview, type TemplatePhoto } from "@/lib/lab/templaterender";
import { gallery, type GalleryItem } from "@/lib/lab/gallery";

/**
 * Templates (/templates): finished posts made from your photos. The list shows
 * each template on sample photos; a template's page takes your photos (from the
 * Library or files), develops them in the look and lays them out. Nothing uploads.
 */
export function TemplatesList() {
  useEffect(() => { document.title = "Templates · Kinora"; }, []);
  return (
    <div className="tpl" data-testid="templates">
      <p className="tpl-lede">Tap one, pick your photos: Kinora develops them in the look and lays them out.</p>
      <div className="tpl-grid">
        {TEMPLATES.map(t => <TemplateCard key={t.id} t={t} />)}
      </div>
    </div>
  );
}

export function TemplateCard({ t, compact }: { t: Template; compact?: boolean }) {
  const url = useTemplatePreview(t);
  return (
    <Link href={`/templates/${t.id}`} className={`tpl-card dk-glass ${compact ? "is-compact" : ""}`} data-testid={`template-${t.id}`}>
      <span className="tpl-thumb" style={{ aspectRatio: `${t.size.w} / ${t.size.h}` }}>
        {url ? <img src={url} alt="" /> : <i className="kob-dev" />}
      </span>
      <span className="tpl-card-body">
        <b>{t.name}</b>
        <small>{t.format} · {t.photos[0] === t.photos[1] ? `${t.photos[0]} photo${t.photos[0] > 1 ? "s" : ""}` : `${t.photos[0]}–${t.photos[1]} photos`}</small>
        {!compact && <span className="tpl-blurb">{t.blurb}</span>}
      </span>
    </Link>
  );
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
  const [result, setResult] = useState<{ blob: Blob; url: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const preview = useTemplatePreview(t, look);
  const topRef = useRef<HTMLDivElement>(null);

  useEffect(() => { gallery.list().then(l => setLibrary(l.filter(i => i.blob.type.startsWith("image/")).slice(0, 30))).catch(() => {}); }, []);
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
    const add = Array.from(list).filter(f => f.type.startsWith("image/")).map(f => ({ id: `f-${uid()}`, name: f.name, blob: f as Blob }));
    if (!add.length) return;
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
    try {
      const blob = await makeTemplate(t, look, photos, caption, (done, total) => setBusy(done < total ? `Developing photo ${done + 1} of ${total}…` : "Laying it out…"));
      setResult({ blob, url: URL.createObjectURL(blob) });
      topRef.current?.scrollIntoView({ block: "start", behavior: "smooth" });
    } catch (e) {
      setError((e as Error).message || "Couldn't make it. Try again.");
    } finally { setBusy(null); }
  };
  const fileName = `${t.id}_${look}_kinora.jpg`;
  const save = () => {
    if (!result) return;
    const a = document.createElement("a"); a.href = result.url; a.download = fileName; document.body.appendChild(a); a.click(); a.remove();
  };
  const file = result ? new File([result.blob], fileName, { type: "image/jpeg" }) : null;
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
        {result ? <img src={result.url} alt={`${t.name} made with your photos`} data-testid="template-result" />
          : preview ? <img src={preview} alt={`${t.name}, example`} /> : <i className="kob-dev" />}
        {!result && <figcaption className="dk-code">Example</figcaption>}
      </figure>

      {result ? (
        <div className="tpl-actions">
          {canShare && <button type="button" className="dk-btn-amber tpl-btn" onClick={share} data-testid="template-share"><Share2 aria-hidden /> Share</button>}
          <button type="button" className={canShare ? "tpl-ghost tpl-btn" : "dk-btn-amber tpl-btn"} onClick={save} data-testid="template-save"><Download aria-hidden /> Save</button>
          <button type="button" className="tpl-ghost tpl-btn" onClick={() => setResult(null)}>Change photos or look</button>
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

          <section className="tpl-sec" aria-label="Your photos">
            <h2 className="tpl-h">Your photos <span>{picked.length} of {min === max ? min : `${min}–${max}`}</span></h2>
            <div className="tpl-pick">
              <label className="tpl-add">
                <input type="file" accept="image/*" multiple={max > 1} className="sr-only" onChange={e => { if (e.target.files) addFiles(e.target.files); e.target.value = ""; }} data-testid="template-files" />
                <ImagePlus aria-hidden /> From files
              </label>
              {[...files.map(f => f.id), ...library.map(l => l.id)].map(pid => {
                const n = picked.indexOf(pid);
                return (
                  <button key={pid} type="button" className="tpl-ph" aria-pressed={n >= 0} onClick={() => toggle(pid)} data-testid="template-photo">
                    <img src={thumbs.get(pid)} alt="" />
                    {n >= 0 && <span className="tpl-n">{max > 1 ? n + 1 : <Check aria-hidden />}</span>}
                  </button>
                );
              })}
            </div>
            {!library.length && !files.length && <p className="tpl-fine">Your Library is empty: add photos from your files.</p>}
          </section>

          {t.caption && (
            <label className="tpl-sec">
              <span className="tpl-h">Caption</span>
              <input className="tpl-in" value={caption} maxLength={34} placeholder="Today's date if left empty" onChange={e => setCaption(e.target.value)} data-testid="template-caption" />
            </label>
          )}

          {error && <p className="tpl-error" role="alert">{error}</p>}
          <button type="button" className="dk-btn-amber tpl-make" disabled={!ready || !!busy} onClick={make} data-testid="template-make">
            {busy ? <><Loader2 className="animate-spin" aria-hidden /> {busy}</> : <><Sparkles aria-hidden /> {ready ? "Make it" : `Pick ${min - picked.length} more photo${min - picked.length > 1 ? "s" : ""}`}</>}
          </button>
          <p className="tpl-fine">Developed on this device with the full film engine. Nothing uploads.</p>
        </>
      )}
    </div>
  );
}
