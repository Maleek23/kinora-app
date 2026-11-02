import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "wouter";
import {
  ArrowLeft, Undo2, Redo2, MonitorSmartphone, Share, Plus, Camera, Trash2, Sparkles,
  SlidersHorizontal, Palette, Film, Crop, Upload, Check, X,
} from "lucide-react";
import {
  ASPECTS, DEFAULT_PARAMS, DEVICES, EXPORT_TARGETS, LOOKS, bakeLut, haldClut, parseCube,
  transform, write3dl, writeCube, type CustomLut, type DeviceProfile, type ExportTarget, type LabParams,
} from "@/lib/lab/pipeline";
import { LabRenderer, cropFor } from "@/lib/lab/renderer";
import { gallery, groupByDate, type GalleryItem } from "@/lib/lab/gallery";

const SAMPLE = "/media/reference/before.png";
const PREVIEW_MAX = 1600;
type Tab = "looks" | "tone" | "color" | "texture" | "crop";

/* Darkroom palette: warm graphite with a single verdigris accent */
const theme = {
  "--lab-bg": "#121110",
  "--lab-panel": "#1b1a18",
  "--lab-raised": "#26241f",
  "--lab-line": "#34312b",
  "--lab-fg": "#ece8df",
  "--lab-muted": "#9b968b",
  "--lab-accent": "#7cc4ae",
  "--lab-accent-fg": "#0f1714",
} as React.CSSProperties;

async function decode(blob: Blob, max: number): Promise<ImageBitmap> {
  const full = await createImageBitmap(blob);
  const s = Math.min(1, max / Math.max(full.width, full.height));
  if (s === 1) return full;
  const bmp = await createImageBitmap(full, { resizeWidth: Math.round(full.width * s), resizeHeight: Math.round(full.height * s), resizeQuality: "high" });
  full.close();
  return bmp;
}

function download(data: Blob, filename: string) {
  const url = URL.createObjectURL(data), a = document.createElement("a");
  a.href = url; a.download = filename; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

const slug = (s: string) => s.trim().replace(/[^\w-]+/g, "_").replace(/^_+|_+$/g, "") || "chroma_look";

// ---------------------------------------------------------------- page

export default function Lab() {
  const [items, setItems] = useState<GalleryItem[]>([]);
  const [active, setActive] = useState<GalleryItem | null>(null);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => { gallery.list().then(list => { setItems(list); setLoaded(true); }); }, []);

  const addFiles = useCallback(async (files: File[] | Blob[], names?: string[]) => {
    const now = Date.now();
    const added: GalleryItem[] = files.map((f, i) => ({
      id: `${now}-${i}-${Math.random().toString(36).slice(2, 7)}`,
      name: names?.[i] ?? ((f as File).name || "Photo"),
      created: now - i, blob: f, params: { ...DEFAULT_PARAMS },
    }));
    for (const it of added) await gallery.put(it);
    setItems(prev => [...added, ...prev]);
    if (added.length === 1) setActive(added[0]);
  }, []);

  const loadSample = useCallback(async () => {
    const blob = await (await fetch(SAMPLE)).blob();
    await addFiles([blob], ["Welder sample"]);
  }, [addFiles]);

  const save = useCallback((item: GalleryItem) => {
    setItems(prev => prev.map(i => (i.id === item.id ? item : i)));
    gallery.put(item);
  }, []);

  const remove = useCallback((id: string) => {
    gallery.remove(id);
    setItems(prev => prev.filter(i => i.id !== id));
  }, []);

  return (
    <div style={theme} className="fixed inset-0 z-50 flex flex-col bg-[var(--lab-bg)] text-[var(--lab-fg)] [font-family:Inter,system-ui,sans-serif] select-none">
      {active
        ? <Editor key={active.id} item={active} onSave={save} onClose={() => setActive(null)} />
        : <Gallery items={items} loaded={loaded} onOpen={setActive} onAdd={addFiles} onSample={loadSample} onRemove={remove} />}
    </div>
  );
}

// ---------------------------------------------------------------- gallery

function Gallery({ items, loaded, onOpen, onAdd, onSample, onRemove }: {
  items: GalleryItem[]; loaded: boolean;
  onOpen: (i: GalleryItem) => void; onAdd: (f: File[]) => void; onSample: () => void; onRemove: (id: string) => void;
}) {
  const [selecting, setSelecting] = useState(false);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const groups = useMemo(() => groupByDate(items), [items]);
  const urls = useMemo(() => new Map(items.map(i => [i.id, URL.createObjectURL(i.blob)])), [items]);
  useEffect(() => () => urls.forEach(u => URL.revokeObjectURL(u)), [urls]);

  const onFiles = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = [...(e.target.files ?? [])].filter(f => f.type.startsWith("image/"));
    if (files.length) onAdd(files);
    e.target.value = "";
  };

  return (
    <>
      <header className="flex items-center gap-2 border-b border-[var(--lab-line)] px-[max(16px,env(safe-area-inset-left))] py-3 pt-[max(12px,env(safe-area-inset-top))]">
        <Link href="/" className="text-[var(--lab-muted)] hover:text-[var(--lab-fg)]" aria-label="Back to Chroma"><ArrowLeft className="h-5 w-5" /></Link>
        <h1 className="text-lg font-semibold tracking-tight">Chroma Lab</h1>
        <div className="ml-auto flex items-center gap-2">
          {items.length > 0 && (
            <PillButton onClick={() => { setSelecting(s => !s); setPicked(new Set()); }}>{selecting ? "Cancel" : "Select"}</PillButton>
          )}
          {selecting && picked.size > 0 && (
            <IconButton label={`Delete ${picked.size} photo${picked.size > 1 ? "s" : ""}`} onClick={() => { picked.forEach(onRemove); setPicked(new Set()); setSelecting(false); }}>
              <Trash2 className="h-4 w-4" />
            </IconButton>
          )}
          <label className="flex cursor-pointer items-center gap-1.5 rounded-full bg-[var(--lab-accent)] px-3.5 py-1.5 text-sm font-medium text-[var(--lab-accent-fg)] focus-within:ring-2 focus-within:ring-[var(--lab-fg)]">
            <Plus className="h-4 w-4" /> Import
            <input type="file" accept="image/*" multiple className="sr-only" onChange={onFiles} data-testid="lab-import" />
          </label>
          <label className="flex cursor-pointer items-center justify-center rounded-full bg-[var(--lab-raised)] p-2 sm:hidden" aria-label="Take a photo">
            <Camera className="h-4 w-4" />
            <input type="file" accept="image/*" capture="environment" className="sr-only" onChange={onFiles} />
          </label>
        </div>
      </header>

      <main className="flex-1 overflow-y-auto px-[max(16px,env(safe-area-inset-left))] pb-[max(24px,env(safe-area-inset-bottom))]">
        {loaded && items.length === 0 && (
          <div className="mx-auto flex max-w-md flex-col items-center gap-4 py-20 text-center">
            <Sparkles className="h-8 w-8 text-[var(--lab-accent)]" />
            <h2 className="text-xl font-semibold">Make a look once. Use it everywhere.</h2>
            <p className="text-sm text-[var(--lab-muted)]">
              Import a photo, shape its tone, color and texture, then check how it reads on phones, laptops, TVs and print.
              Export the look as a LUT for Resolve, Premiere, Final Cut, CapCut, Photoshop and more.
            </p>
            <div className="flex flex-wrap justify-center gap-2">
              <PillButton onClick={onSample}>Try the sample photo</PillButton>
            </div>
            <p className="text-xs text-[var(--lab-muted)]">Photos stay on this device.</p>
          </div>
        )}
        {groups.map(g => (
          <section key={g.label} className="mt-5">
            <h2 className="mb-2 text-sm font-semibold text-[var(--lab-muted)]">{g.label}</h2>
            <div className="grid grid-cols-3 gap-0.5 sm:grid-cols-4 md:grid-cols-6 lg:grid-cols-8">
              {g.items.map(it => {
                const on = picked.has(it.id);
                return (
                  <button
                    key={it.id}
                    type="button"
                    onClick={() => selecting
                      ? setPicked(p => { const n = new Set(p); n.has(it.id) ? n.delete(it.id) : n.add(it.id); return n; })
                      : onOpen(it)}
                    className="relative aspect-square overflow-hidden bg-[var(--lab-raised)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--lab-accent)]"
                    aria-label={`${selecting ? "Select" : "Edit"} ${it.name}`}
                  >
                    <img src={urls.get(it.id)} alt="" className="h-full w-full object-cover" draggable={false} />
                    {it.params.look !== "neutral" && (
                      <span className="absolute bottom-1 left-1 rounded bg-black/60 px-1.5 text-[10px] text-white">
                        {LOOKS.find(l => l.id === it.params.look)?.name ?? "Custom"}
                      </span>
                    )}
                    {selecting && (
                      <span className={`absolute right-1 top-1 flex h-5 w-5 items-center justify-center rounded-full border border-white ${on ? "bg-[var(--lab-accent)]" : "bg-black/40"}`}>
                        {on && <Check className="h-3 w-3 text-[var(--lab-accent-fg)]" />}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </section>
        ))}
      </main>
    </>
  );
}

// ---------------------------------------------------------------- editor

function Editor({ item, onSave, onClose }: { item: GalleryItem; onSave: (i: GalleryItem) => void; onClose: () => void }) {
  const [hist, setHist] = useState<{ params: LabParams; past: LabParams[]; future: LabParams[] }>({ params: item.params, past: [], future: [] });
  const params = hist.params;
  const lastEdit = useRef<{ key: string; at: number }>({ key: "", at: 0 });
  const [tab, setTab] = useState<Tab>("looks");
  const [device, setDevice] = useState<DeviceProfile>(DEVICES[0]);
  const [sheet, setSheet] = useState<"device" | "export" | null>(null);
  const [custom, setCustom] = useState<CustomLut | null>(null);
  const [showOriginal, setShowOriginal] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [srcSize, setSrcSize] = useState({ w: 0, h: 0 });

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const rendererRef = useRef<LabRenderer | null>(null);
  const bitmapRef = useRef<ImageBitmap | null>(null);
  const seed = useMemo(() => Math.random() * 1000, []);
  const [stage, setStage] = useState({ w: 0, h: 0 });

  // Every change is undoable. A slider drag counts as one step, not hundreds.
  const setParams = useCallback((patch: Partial<LabParams>) => {
    const key = Object.keys(patch).join(","), now = Date.now();
    const merge = lastEdit.current.key === key && now - lastEdit.current.at < 600;
    lastEdit.current = { key, at: now };
    setHist(h => ({
      params: { ...h.params, ...patch },
      past: merge ? h.past : [...h.past.slice(-49), h.params],
      future: [],
    }));
  }, []);
  const undo = () => { lastEdit.current.key = ""; setHist(h => h.past.length ? { params: h.past[h.past.length - 1], past: h.past.slice(0, -1), future: [h.params, ...h.future] } : h); };
  const redo = () => { lastEdit.current.key = ""; setHist(h => h.future.length ? { params: h.future[0], past: [...h.past, h.params], future: h.future.slice(1) } : h); };

  useEffect(() => {
    const t = setTimeout(() => onSave({ ...item, params }), 400);
    return () => clearTimeout(t);
  }, [params]); // eslint-disable-line react-hooks/exhaustive-deps

  // Load the photo into the GPU
  useEffect(() => {
    let alive = true;
    try { rendererRef.current = new LabRenderer(canvasRef.current!); }
    catch (e) { setError((e as Error).message); return; }
    decode(item.blob, PREVIEW_MAX).then(bmp => {
      if (!alive) return;
      bitmapRef.current = bmp;
      rendererRef.current!.setImage(bmp);
      setSrcSize({ w: bmp.width, h: bmp.height });
    }).catch(() => setError("This photo couldn't be opened. Try a JPG, PNG or HEIC exported from your camera roll."));
    return () => { alive = false; bitmapRef.current?.close(); };
  }, [item.blob]);

  // Track the stage size so the canvas fits any screen and rotation
  useEffect(() => {
    const el = stageRef.current; if (!el) return;
    const ro = new ResizeObserver(([e]) => setStage({ w: e.contentRect.width, h: e.contentRect.height }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Re-bake the LUT whenever color settings change
  const colorKey = JSON.stringify([params.exposure, params.contrast, params.highlights, params.shadows, params.temperature, params.tint, params.saturation, params.look, params.lookStrength, custom?.title]);
  const neutralLut = useMemo(() => bakeLut(DEFAULT_PARAMS, null, 17), []);
  useEffect(() => {
    const r = rendererRef.current; if (!r) return;
    if (showOriginal) r.setLut(neutralLut, 17);
    else r.setLut(bakeLut(params, custom, 33), 33);
  }, [colorKey, showOriginal]); // eslint-disable-line react-hooks/exhaustive-deps

  const ratio = ASPECTS.find(a => a.id === params.aspect)?.ratio ?? null;
  const crop = cropFor(ratio, srcSize.w || 1, srcSize.h || 1);
  const outAspect = ((srcSize.w || 1) * crop[2]) / ((srcSize.h || 1) * crop[3]);

  // Fit the displayed image into the stage (inside the device frame, when one is on)
  const pad = device.frame === "none" ? 0 : 28;
  const availW = Math.max(1, stage.w - pad * 2), availH = Math.max(1, stage.h - pad * 2);
  const dispW = Math.min(availW, availH * outAspect), dispH = dispW / outAspect;

  useEffect(() => {
    const r = rendererRef.current; if (!r || !srcSize.w || !dispW) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.round(dispW * dpr), h = Math.round(dispH * dpr);
    const id = requestAnimationFrame(() => r.render({
      grain: showOriginal ? 0 : params.grain, grainSize: params.grainSize,
      halation: showOriginal ? 0 : params.halation, halationRadius: params.halationRadius,
      crop, device: device.id === "screen" ? null : device, seed, outScale: 1,
    }, w, h));
    return () => cancelAnimationFrame(id);
  });

  const exportFile = async (t: ExportTarget, name: string) => {
    const base = slug(name);
    if (t.id === "cube") return download(new Blob([writeCube(bakeLut(params, custom, 33), 33, name)]), `${base}.cube`);
    if (t.id === "cube65") return download(new Blob([writeCube(bakeLut(params, custom, 65), 65, name)]), `${base}_65.cube`);
    if (t.id === "3dl") return download(new Blob([write3dl(params, custom)]), `${base}.3dl`);
    if (t.id === "hald") {
      const c = document.createElement("canvas"); c.width = c.height = 512;
      c.getContext("2d")!.putImageData(haldClut(params, custom), 0, 0);
      return new Promise<void>(res => c.toBlob(b => { if (b) download(b, `${base}_hald.png`); res(); }, "image/png"));
    }
    // Finished photo: full resolution, texture and crop included, no device emulation
    const full = await decode(item.blob, 8192);
    const c = document.createElement("canvas");
    const r = new LabRenderer(c);
    r.setImage(full); r.setLut(bakeLut(params, custom, 33), 33);
    const fc = cropFor(ratio, full.width, full.height);
    const w = Math.round(full.width * fc[2]), h = Math.round(full.height * fc[3]);
    r.render({ grain: params.grain, grainSize: params.grainSize, halation: params.halation, halationRadius: params.halationRadius, crop: fc, device: null, seed, outScale: full.width / (srcSize.w || full.width) }, w, h);
    full.close();
    const blob = await new Promise<Blob | null>(res => c.toBlob(res, "image/jpeg", 0.92));
    r.gl.getExtension("WEBGL_lose_context")?.loseContext();
    if (!blob) throw new Error("The photo couldn't be encoded.");
    const file = new File([blob], `${base}.jpg`, { type: "image/jpeg" });
    if (navigator.canShare?.({ files: [file] })) {
      try { await navigator.share({ files: [file], title: name }); return; } catch { /* fall back to download */ }
    }
    download(blob, file.name);
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
      <div className="flex min-h-0 flex-1 flex-col">
        {/* toolbar */}
        <div className="flex items-center gap-2 px-[max(12px,env(safe-area-inset-left))] py-2 pt-[max(8px,env(safe-area-inset-top))]">
          <button type="button" onClick={onClose} className="rounded-full bg-[var(--lab-accent)] px-4 py-1.5 text-sm font-semibold text-[var(--lab-accent-fg)]">Done</button>
          <IconButton label="Undo" onClick={undo} disabled={!hist.past.length}><Undo2 className="h-4 w-4" /></IconButton>
          <IconButton label="Redo" onClick={redo} disabled={!hist.future.length}><Redo2 className="h-4 w-4" /></IconButton>
          <div className="ml-auto flex items-center gap-2">
            <button type="button" onClick={() => setSheet("device")} className="flex items-center gap-1.5 rounded-full bg-[var(--lab-raised)] px-3 py-1.5 text-sm" data-testid="lab-device">
              <MonitorSmartphone className="h-4 w-4" /><span className="max-w-[9rem] truncate">{device.name}</span>
            </button>
            <IconButton label="Export" onClick={() => setSheet("export")} testId="lab-export"><Share className="h-4 w-4" /></IconButton>
          </div>
        </div>

        {/* stage */}
        <div ref={stageRef} className="relative flex min-h-0 flex-1 items-center justify-center overflow-hidden">
          {error ? <p className="max-w-sm px-6 text-center text-sm text-[var(--lab-muted)]">{error}</p> : (
            <DeviceFrame frame={device.frame} w={dispW} h={dispH}>
              <canvas
                ref={canvasRef}
                style={{ width: dispW, height: dispH }}
                className="block touch-none"
                onPointerDown={() => setShowOriginal(true)}
                onPointerUp={() => setShowOriginal(false)}
                onPointerLeave={() => setShowOriginal(false)}
                onPointerCancel={() => setShowOriginal(false)}
                aria-label="Photo preview. Press and hold to see the original."
              />
            </DeviceFrame>
          )}
          {showOriginal && <span className="pointer-events-none absolute left-3 top-3 rounded bg-black/60 px-2 py-0.5 text-xs text-white">Original</span>}
          {device.id !== "screen" && !showOriginal && (
            <span className="pointer-events-none absolute bottom-2 left-1/2 -translate-x-1/2 rounded-full bg-black/60 px-3 py-1 text-[11px] text-white/90">Simulating {device.name}</span>
          )}
        </div>
      </div>

      {/* controls: bottom sheet on phones, side column on desktop */}
      <div className="flex flex-col border-t border-[var(--lab-line)] bg-[var(--lab-panel)] lg:w-[380px] lg:border-l lg:border-t-0">
        <div className="max-h-[38dvh] overflow-y-auto px-[max(16px,env(safe-area-inset-left))] py-3 lg:max-h-none lg:flex-1">
          {tab === "looks" && <LooksPanel params={params} setParams={setParams} custom={custom} setCustom={setCustom} />}
          {tab === "tone" && (
            <div className="grid gap-3">
              <Slider label="Exposure" unit=" EV" min={-2} max={2} step={0.05} value={params.exposure} onChange={v => setParams({ exposure: v })} />
              <Slider label="Contrast" min={-1} max={1} value={params.contrast} onChange={v => setParams({ contrast: v })} />
              <Slider label="Highlights" min={-1} max={1} value={params.highlights} onChange={v => setParams({ highlights: v })} />
              <Slider label="Shadows" min={-1} max={1} value={params.shadows} onChange={v => setParams({ shadows: v })} />
            </div>
          )}
          {tab === "color" && (
            <div className="grid gap-3">
              <Slider label="Temperature" min={-1} max={1} value={params.temperature} onChange={v => setParams({ temperature: v })} track="linear-gradient(90deg,#5b8fd6,#9a9a9a,#e0a04a)" />
              <Slider label="Tint" min={-1} max={1} value={params.tint} onChange={v => setParams({ tint: v })} track="linear-gradient(90deg,#4fa86a,#9a9a9a,#c460b4)" />
              <Slider label="Saturation" min={-1} max={1} value={params.saturation} onChange={v => setParams({ saturation: v })} />
            </div>
          )}
          {tab === "texture" && (
            <div className="grid gap-3">
              <Slider label="Grain" min={0} max={1} value={params.grain} onChange={v => setParams({ grain: v })} />
              <Slider label="Grain size" min={0.5} max={3} value={params.grainSize} defaultValue={1} onChange={v => setParams({ grainSize: v })} />
              <Slider label="Halation" min={0} max={1} value={params.halation} onChange={v => setParams({ halation: v })} />
              <Slider label="Halation spread" min={0.2} max={1} value={params.halationRadius} defaultValue={0.5} onChange={v => setParams({ halationRadius: v })} />
              <p className="text-xs text-[var(--lab-muted)]">Texture is applied to exported photos. LUT files carry color only.</p>
            </div>
          )}
          {tab === "crop" && (
            <div className="flex flex-wrap gap-2">
              {ASPECTS.map(a => (
                <Chip key={a.id} on={params.aspect === a.id} onClick={() => setParams({ aspect: a.id })}>{a.name}</Chip>
              ))}
            </div>
          )}
        </div>
        <nav className="grid grid-cols-5 border-t border-[var(--lab-line)] pb-[env(safe-area-inset-bottom)]" aria-label="Edit tools">
          {([["looks", "Looks", Sparkles], ["tone", "Tone", SlidersHorizontal], ["color", "Color", Palette], ["texture", "Texture", Film], ["crop", "Crop", Crop]] as const).map(([id, label, Icon]) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              aria-pressed={tab === id}
              className={`flex flex-col items-center gap-0.5 py-2.5 text-[11px] ${tab === id ? "text-[var(--lab-accent)]" : "text-[var(--lab-muted)]"}`}
            >
              <Icon className="h-5 w-5" />{label}
            </button>
          ))}
        </nav>
      </div>

      {sheet === "device" && (
        <Sheet title="Preview on a device" onClose={() => setSheet(null)}>
          <p className="mb-3 text-xs text-[var(--lab-muted)]">An approximation of how each screen or surface typically renders the same file. Your export doesn't change.</p>
          <div className="grid gap-1.5">
            {DEVICES.map(d => (
              <button key={d.id} type="button" onClick={() => { setDevice(d); setSheet(null); }}
                className={`rounded-xl border px-3 py-2.5 text-left ${device.id === d.id ? "border-[var(--lab-accent)] bg-[var(--lab-raised)]" : "border-[var(--lab-line)]"}`}>
                <div className="text-sm font-medium">{d.name}</div>
                <div className="text-xs text-[var(--lab-muted)]">{d.note}</div>
              </button>
            ))}
          </div>
        </Sheet>
      )}
      {sheet === "export" && <ExportSheet defaultName={`${LOOKS.find(l => l.id === params.look)?.name ?? custom?.title ?? "Chroma"} look`} onExport={exportFile} onClose={() => setSheet(null)} />}
    </div>
  );
}

// ---------------------------------------------------------------- panels

function LooksPanel({ params, setParams, custom, setCustom }: {
  params: LabParams; setParams: (p: Partial<LabParams>) => void; custom: CustomLut | null; setCustom: (c: CustomLut | null) => void;
}) {
  const [msg, setMsg] = useState<string | null>(null);
  const swatches = useMemo(() => {
    // Each look applied to a fixed set of reference colors, so chips show what the look does
    const refs: [number, number, number][] = [[0.12, 0.13, 0.16], [0.82, 0.6, 0.48], [0.34, 0.5, 0.36], [0.4, 0.55, 0.75], [0.93, 0.9, 0.84]];
    const toCss = (c: number[]) => `rgb(${c.map(v => Math.round(v * 255)).join(",")})`;
    return Object.fromEntries(LOOKS.map(l => [l.id, refs.map(r => toCss(transform(r, { ...DEFAULT_PARAMS, look: l.id }, null)))]));
  }, []);

  const onCube = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0]; e.target.value = "";
    if (!f) return;
    try {
      const lut = parseCube(await f.text(), f.name.replace(/\.cube$/i, ""));
      setCustom(lut); setParams({ look: "custom", lookStrength: 1 }); setMsg(`Loaded ${lut.title} (${lut.size}³).`);
    } catch (err) { setMsg((err as Error).message); }
  };

  return (
    <div className="grid gap-3">
      <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
        {LOOKS.map(l => (
          <button key={l.id} type="button" onClick={() => setParams({ look: l.id })} aria-pressed={params.look === l.id}
            className={`w-24 shrink-0 rounded-xl border p-1.5 text-left ${params.look === l.id ? "border-[var(--lab-accent)]" : "border-[var(--lab-line)]"}`}>
            <div className="flex h-10 overflow-hidden rounded-md">{swatches[l.id].map((c, i) => <span key={i} className="flex-1" style={{ background: c }} />)}</div>
            <div className="mt-1 truncate text-xs font-medium">{l.name}</div>
          </button>
        ))}
        {custom && (
          <button type="button" onClick={() => setParams({ look: "custom" })} aria-pressed={params.look === "custom"}
            className={`w-24 shrink-0 rounded-xl border p-1.5 text-left ${params.look === "custom" ? "border-[var(--lab-accent)]" : "border-[var(--lab-line)]"}`}>
            <div className="flex h-10 items-center justify-center rounded-md bg-[var(--lab-raised)] text-[10px] text-[var(--lab-muted)]">.cube</div>
            <div className="mt-1 truncate text-xs font-medium">{custom.title}</div>
          </button>
        )}
      </div>
      <p className="text-xs text-[var(--lab-muted)]">
        {params.look === "custom" ? `Your LUT: ${custom?.title}` : LOOKS.find(l => l.id === params.look)?.note}
      </p>
      <Slider label="Look strength" min={0} max={1} value={params.lookStrength} defaultValue={1} onChange={v => setParams({ lookStrength: v })} percent />
      <label className="flex cursor-pointer items-center gap-2 text-sm text-[var(--lab-muted)] hover:text-[var(--lab-fg)]">
        <Upload className="h-4 w-4" /> Import a .cube LUT
        <input type="file" accept=".cube" className="sr-only" onChange={onCube} />
      </label>
      {msg && <p className="text-xs text-[var(--lab-muted)]" role="status">{msg}</p>}
    </div>
  );
}

function ExportSheet({ defaultName, onExport, onClose }: { defaultName: string; onExport: (t: ExportTarget, name: string) => Promise<void> | void; onClose: () => void }) {
  const [name, setName] = useState(defaultName);
  const [busy, setBusy] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  return (
    <Sheet title="Export" onClose={onClose}>
      <label className="mb-3 grid gap-1 text-xs text-[var(--lab-muted)]" htmlFor="lab-look-name">
        Look name
        <input id="lab-look-name" value={name} onChange={e => setName(e.target.value)} className="rounded-lg border border-[var(--lab-line)] bg-[var(--lab-raised)] px-3 py-2 text-sm text-[var(--lab-fg)]" />
      </label>
      <div className="grid gap-1.5">
        {EXPORT_TARGETS.map(t => (
          <button key={t.id} type="button" disabled={!!busy}
            onClick={async () => {
              setBusy(t.id); setStatus(null);
              try { await onExport(t, name); setStatus(`${t.label} ready.`); }
              catch (e) { setStatus((e as Error).message || "Export failed. Try again."); }
              finally { setBusy(null); }
            }}
            className="rounded-xl border border-[var(--lab-line)] px-3 py-2.5 text-left hover:border-[var(--lab-accent)] disabled:opacity-50">
            <div className="flex items-center justify-between text-sm font-medium">
              {t.label}<span className="text-xs text-[var(--lab-muted)]">{busy === t.id ? "Working…" : `.${t.ext}`}</span>
            </div>
            <div className="text-xs text-[var(--lab-muted)]">{t.apps}</div>
          </button>
        ))}
      </div>
      <p className="mt-3 text-xs text-[var(--lab-muted)]">
        LUTs expect Rec.709 / sRGB footage. For log footage, convert to Rec.709 first. Lightroom can't load LUT files directly; use the photo export or Photoshop's Color Lookup.
      </p>
      {status && <p className="mt-2 text-xs" role="status">{status}</p>}
    </Sheet>
  );
}

// ---------------------------------------------------------------- bits

function DeviceFrame({ frame, w, h, children }: { frame: DeviceProfile["frame"]; w: number; h: number; children: React.ReactNode }) {
  // Always the same element, so switching devices never remounts the canvas and loses its GPU context
  const styles: Record<string, string> = {
    none: "",
    phone: "rounded-[28px] border-[10px] border-[#050505] shadow-[0_0_0_2px_#3a3a3a]",
    laptop: "rounded-t-xl border-[10px] border-b-[18px] border-[#0b0b0b] shadow-[0_0_0_1px_#444]",
    tv: "rounded-sm border-[8px] border-[#080808] shadow-[0_10px_30px_rgba(0,0,0,.6)]",
    paper: "border-[14px] border-[#f2efe8] shadow-[0_6px_24px_rgba(0,0,0,.5)]",
  };
  return <div className={`overflow-hidden ${styles[frame]}`} style={{ width: w, height: h, boxSizing: "content-box" }}>{children}</div>;
}

function Slider({ label, value, onChange, min, max, step = 0.01, unit = "", defaultValue = 0, track, percent }: {
  label: string; value: number; onChange: (v: number) => void; min: number; max: number; step?: number;
  unit?: string; defaultValue?: number; track?: string; percent?: boolean;
}) {
  const id = `lab-${label.toLowerCase().replace(/\W+/g, "-")}`;
  const shown = percent ? `${Math.round(value * 100)}%` : `${value > 0 && min < 0 ? "+" : ""}${value.toFixed(2)}${unit}`;
  return (
    <div className="grid gap-1">
      <div className="flex items-baseline justify-between text-xs">
        <label htmlFor={id} className="text-[var(--lab-fg)]" onDoubleClick={() => onChange(defaultValue)} title="Double-click to reset">{label}</label>
        <button type="button" className="tabular-nums text-[var(--lab-muted)] hover:text-[var(--lab-fg)]" onClick={() => onChange(defaultValue)} aria-label={`Reset ${label}`}>{shown}</button>
      </div>
      <input id={id} type="range" min={min} max={max} step={step} value={value}
        onChange={e => onChange(Number(e.target.value))}
        className="lab-range h-6 w-full"
        style={track ? ({ "--lab-track": track } as React.CSSProperties) : undefined} />
    </div>
  );
}

function Chip({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" onClick={onClick} aria-pressed={on}
      className={`rounded-full px-3.5 py-1.5 text-sm ${on ? "bg-[var(--lab-fg)] text-[var(--lab-bg)]" : "bg-[var(--lab-raised)] text-[var(--lab-fg)]"}`}>
      {children}
    </button>
  );
}

function PillButton({ onClick, children }: { onClick: () => void; children: React.ReactNode }) {
  return <button type="button" onClick={onClick} className="rounded-full bg-[var(--lab-raised)] px-3.5 py-1.5 text-sm">{children}</button>;
}

function IconButton({ label, onClick, disabled, children, testId }: { label: string; onClick: () => void; disabled?: boolean; children: React.ReactNode; testId?: string }) {
  return (
    <button type="button" aria-label={label} title={label} onClick={onClick} disabled={disabled} data-testid={testId}
      className="flex h-9 w-9 items-center justify-center rounded-full bg-[var(--lab-raised)] disabled:opacity-35">
      {children}
    </button>
  );
}

function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", k); return () => window.removeEventListener("keydown", k);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-[60] flex items-end justify-center bg-black/50 sm:items-center" onClick={onClose}>
      <div role="dialog" aria-label={title} onClick={e => e.stopPropagation()}
        className="max-h-[85dvh] w-full overflow-y-auto rounded-t-2xl bg-[var(--lab-panel)] px-[max(16px,env(safe-area-inset-left))] pb-[max(16px,env(safe-area-inset-bottom))] pt-3 sm:max-w-md sm:rounded-2xl">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-base font-semibold">{title}</h2>
          <button type="button" onClick={onClose} aria-label="Close" className="rounded-full p-1.5 hover:bg-[var(--lab-raised)]"><X className="h-4 w-4" /></button>
        </div>
        {children}
      </div>
    </div>
  );
}
