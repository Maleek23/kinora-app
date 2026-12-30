import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation, useSearch } from "wouter";
import { goBack } from "@/lib/nav-history";
import { FILM_SECTIONS, SectionChips, looksFor, startSection, surpriseStyle, type LookFilter } from "./SectionChips";
import { startParams } from "@/lib/firstrun";
import { TickWheel, signed, type WheelSpec } from "./develop/TickWheel";
import { FilmShelf } from "./develop/FilmShelf";
import { ExportScreen } from "./develop/ExportScreen";
import type { LutFormat } from "./develop/exportTargets";
import { LR_PROFILE_SIZE, writeLightroomProfile } from "@/lib/lab/lrprofile";
import { familyOf, lookCode, lookTitle } from "./develop/film";
import {
  ArrowLeft, Undo2, Redo2, Share, Plus, Camera, Trash2,
  Film, Crop, Upload, Check, X, Play, Pause, Volume2, VolumeX, Image as ImageIcon, Bookmark, Library, Download, Layers, ScanSearch,
  BookOpen, ClipboardPaste, Aperture, Sun, Droplet, Eye, MoreHorizontal, ChevronLeft, ChevronRight, type LucideIcon,
  SlidersHorizontal, FlipHorizontal2, FlipVertical2, RectangleVertical, ImageOff,
} from "lucide-react";
import { GradeTab } from "./develop/GradeTab";
import { SafeThumb } from "@/components/lab/SafeThumb";
import { copyEdit, pastePatch, readCopiedEdit } from "@/lib/lab/batch";
import { histPath, readHistogram, type Histogram } from "@/lib/lab/histogram";
import { exportVideo, isVideo, onEachFrame, probeVideoExport, probeVideoColor, maxEdgeFor, HDR_VIDEO_NOTE, type VideoChoice } from "@/lib/lab/video";
import { FORMAT_INFO, exportPhoto, exportSize, fileSuffix, isIOS, loadPhotoChoice, type PhotoChoice } from "@/lib/lab/photoexport";
import { deliverFile, deliveryStatusText, isPreparedDelivery, prepareDelivery, type DeliverDeps, type FinishedDelivery, type PreparedDelivery } from "@/lib/lab/deliver";
import { useAuth } from "@/hooks/use-auth";
import { TIER_CONFIG, lutGate, normalizeTier, photoGate, videoGate } from "@shared/tiers";
import { ExportGateError, countLut, lutsUsed } from "@/lib/exportGate";
import { PhotoFormatSection, VideoQualitySection } from "./ExportFormat";
import { estimateSceneKelvin } from "@/lib/lab/filmbalance";
import { describeSource, readSourceInfo } from "@/lib/lab/meta";
import { LOG_SPACES, RESOLVE_PROJECTS, bakeLogLut, dwgCubeFileName, lastLogSpace, lastResolveProject, managedHint, managedLabel, rememberLogSpace, rememberResolveProject, shortName, writeLogCube, type ResolveProject } from "@/lib/lab/logexport";
import {
  ASPECTS, cropRect, orientFor, DEFAULT_PARAMS, DEVICES, EXPORT_TARGETS, LOOKS, LOOK_SECTIONS, PRINT_LAB_KEYS, printLabState, sectionOf, bakeLut, haldClut, imageStats, matchLut, parseCube, pickLook, identityLut, sampleCustom, lookOnly, bakeHeadLut, needsHeadLut,
  filmTableReady, transform, write3dl, writeCube, type CustomLut, type DeviceProfile, type ExportTarget, type LabParams,
} from "@/lib/lab/pipeline";
import { LabRenderer } from "@/lib/lab/renderer";
import { bakeLutAsync, ensureFilmTable, ensureFilmTableBounded } from "@/lib/lab/colorworker";
import { GAUGES, frameSeed, textureState, type Gauge } from "@/lib/lab/texture";
import { RecipeSheet } from "@/pages/looks/RecipeSheet";
import { RecipeCodeError, decodeRecipe, encodeRecipe, recipePatch } from "@/lib/lab/recipecode";
import { PostComposer } from "@/components/community/PostComposer";
import { Users } from "lucide-react";
import { Bi, STRINGS } from "@/lib/i18n/features";
import { SkinMeter, skinSettings, sourceLut, grabVideoFrames, type SkinMeasure } from "@/lib/lab/skin";
import { writeKinora } from "@/lib/lab/lookfile";
import { DEFAULT_CATEGORIES, gallery, groupByDate, labRolls, library, useLibraryRevision, type GalleryItem, type SavedLook } from "@/lib/lab/gallery";
import { CameraView, type CaptureOpts } from "./Camera";
import { RollView } from "./RollView";
import { DiaryView } from "./DiaryView";
import { DIARY_ID, developNow, labCountdown, rollHidden, rollStage, rolls as currentRoll, type LabRoll } from "@/lib/lab/shoot";
import { Chip, Group, More, Slider } from "./controls";
import { GradePanel, PrintSection } from "./GradePanel";
import type { Grade } from "@/lib/lab/grade";
import { BeforeAfterExport, CompareBadge, SplitOverlay, runBeforeAfter, useCrossfade, type BAKind } from "./BeforeAfter";
import type { BAOptions } from "@/lib/lab/beforeafter";
import { alignPair, decodeTo, fitPairsRobust, type PairFit } from "@/lib/lab/pairs";
import { ANALYSIS_EDGE, DEFAULT_STRENGTHS, TYPICAL_SOURCE, blendProfiles, buildLook, combine, measure, type Analysis, type LookProfile, type LookStrengths } from "@/lib/lab/analyzer";
import { dngToImage, isDng } from "@/lib/lab/dng";
import { arrange, lookKey, renderThumb, useLookPrefs } from "@/lib/lab/looklib";
import { track } from "@/lib/analytics";
import { betaStep } from "@/lib/beta";
import { develop, haptic } from "@/lib/motion";
import { lastEdit as recentEdit } from "@/lib/lab/recent";
import { FilmStripProgress, useDonePulse } from "@/components/motion/Film";

const SAMPLE = "media/reference/before.png"; // relative, so the Lab also works when hosted under another path
const PREVIEW_MAX = 1600;
type Tab = "look" | "light" | "color" | "grade" | "film" | "crop";
import { useLookThumbs, type SourcePixels, type ThumbJob } from "./develop/thumbs";
import { tours, useAutoTour } from "@/components/motion/Tour";
import { useDarkStatusBar } from "@/lib/native/statusbar";

/* Kinora's own design tokens, so Lab follows the platform palette and its light/dark mode */
const theme = {
  "--lab-bg": "hsl(var(--background))",
  "--lab-panel": "hsl(var(--card))",
  "--lab-raised": "hsl(var(--muted))",
  "--lab-line": "hsl(var(--border))",
  "--lab-fg": "hsl(var(--foreground))",
  "--lab-muted": "hsl(var(--muted-foreground))",
  "--lab-accent": "hsl(var(--primary))",
  "--lab-accent-fg": "hsl(var(--primary-foreground))",
} as React.CSSProperties;

/* Darkroom: neutral dark surfaces for the editor and camera, so colour is judged against a neutral surround */
const darkroom = {
  "--lab-bg": "var(--dr-bg)",
  "--lab-panel": "var(--dr-panel)",
  "--lab-raised": "var(--dr-raised)",
  "--lab-line": "var(--dr-line)",
  "--lab-fg": "var(--dr-fg)",
  "--lab-muted": "var(--dr-muted)",
  "--lab-accent": "var(--dr-accent)",
  "--lab-accent-fg": "var(--dr-accent-fg)",
  colorScheme: "dark",
} as React.CSSProperties;

/**
 * Decode an image. `raw` keeps the file's own colour encoding (no conversion to
 * sRGB), used for Display P3 photos so their widest colours aren't clipped before
 * the pipeline converts them; browsers that ignore the option fall back to sRGB.
 */
async function decode(blob: Blob, max: number, raw = false, onFull?: (w: number, h: number) => void): Promise<ImageBitmap> {
  const full = await createImageBitmap(blob, raw ? { colorSpaceConversion: "none" } : undefined);
  onFull?.(full.width, full.height);
  const s = Math.min(1, max / Math.max(full.width, full.height));
  if (s === 1) return full;
  const bmp = await createImageBitmap(full, { resizeWidth: Math.round(full.width * s), resizeHeight: Math.round(full.height * s), resizeQuality: "high", ...(raw ? { colorSpaceConversion: "none" as const } : {}) });
  full.close();
  return bmp;
}

type HostSave = (data: Blob, filename: string) => Promise<void>;
/** fit: export within the free tier instead of asking for a plan (the export sheet's "free" button). */
type ExportOpts = { photo?: PhotoChoice; video?: VideoChoice; fit?: boolean;
  /** Deliver in this call instead of holding the render for a Save / Share tap
   *  (the More-options sheet keeps its one-tap behaviour; the Export screen's
   *  two-step flow leaves this off). */
  deliverNow?: boolean };

/** Embedded hosts (e.g. a sandboxed preview) can supply their own save; otherwise use a normal browser download. */
function download(data: Blob, filename: string) {
  track("first_export", { once: true });
  betaStep(/\.(cube|3dl|dctl|look|xmp|zip)$/i.test(filename) ? "export_lut" : "develop_photo");
  const host = (window as unknown as { chromaLabSave?: HostSave }).chromaLabSave;
  if (host) return host(data, filename);
  const url = URL.createObjectURL(data), a = document.createElement("a");
  a.href = url; a.download = filename; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

/** Five reference colors run through a look, so a chip shows what the look does at a glance. */
const SWATCH_REFS: [number, number, number][] = [[0.12, 0.13, 0.16], [0.82, 0.6, 0.48], [0.34, 0.5, 0.36], [0.4, 0.55, 0.75], [0.93, 0.9, 0.84]];
const swatchFor = (p: LabParams, custom: CustomLut | null) =>
  SWATCH_REFS.map(r => `rgb(${transform(r, p, custom).map(v => Math.round(v * 255)).join(",")})`);

/** What kind of file this is, and what that means for the look. */
function sourceNote(b: Blob): string {
  if (/image\/(jpe?g|heic|heif)/.test(b.type)) return "Phone JPEG/HEIC: the phone has already added contrast, sharpening and saturation. Undo phone processing flattens that so the stock develops cleaner material. For the cleanest shadows, shoot with the Lab camera in Merge mode.";
  if (/video\//.test(b.type)) return "Video: phone clips are processed too; Undo phone processing flattens the baked-in contrast.";
  if (/image\/png/.test(b.type)) return "PNG: usually a screenshot or an export that's already been processed.";
  return "Unknown source format.";
}

const fmtTime = (t: number) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, "0")}`;
const slug = (s: string) => s.trim().replace(/[^\w-]+/g, "_").replace(/^_+|_+$/g, "") || "chroma_look";

// ---------------------------------------------------------------- page

export default function Lab({ inShell = false }: { inShell?: boolean } = {}) {
  const [items, setItems] = useState<GalleryItem[]>([]);
  const itemsRef = useRef(items); itemsRef.current = items;
  const [active, setActive] = useState<GalleryItem | null>(null);
  const [loaded, setLoaded] = useState(false);
  const search = useSearch();
  const [, navigate] = useLocation();

  useEffect(() => { gallery.list({ all: true }).then(list => { setItems(list); setLoaded(true); }); }, []);

  // ラボ時間: rolls at the lab stay out of sight until they're ready
  const [labMap, setLabMap] = useState<Map<string, LabRoll>>(new Map());
  const reloadLab = useCallback(() => labRolls.list().then(l => setLabMap(new Map(l.map(r => [r.id, r])))), []);
  const [labNow, setLabNow] = useState(Date.now);

  // Each screen is a history entry, so back/forward, swipe-back and Android
  // back step one level at a time: /lab, /lab?photo=<id>, /lab?view=looks, /lab?camera=1.
  const q = new URLSearchParams(search);
  const photoId = q.get("photo");
  const view: "gallery" | "library" = q.get("view") === "looks" ? "library" : "gallery";
  const applyLookId = q.get("apply"); // a saved look to put on the photo being opened (from My looks)
  const newLookId = q.get("new"); // a look just saved from Look Lab, highlighted in My looks
  const camera = q.get("camera") === "1";
  const rollId = q.get("roll");
  useEffect(() => { reloadLab(); }, [rollId, q.get("camera"), reloadLab]); // eslint-disable-line react-hooks/exhaustive-deps
  // Wake when the next roll is ready: show it, and say so (a notification where the browser allows one)
  useEffect(() => {
    const next = [...labMap.values()].filter(r => rollStage(r, labNow) === "lab").map(r => r.readyAt!).sort((a, b) => a - b)[0];
    const recheck = () => setLabNow(Date.now());
    const t = next ? window.setTimeout(recheck, Math.min(2 ** 31 - 1, Math.max(0, next - Date.now()) + 250)) : 0;
    document.addEventListener("visibilitychange", recheck);
    return () => { clearTimeout(t); document.removeEventListener("visibilitychange", recheck); };
  }, [labMap, labNow]);
  useEffect(() => {
    for (const r of labMap.values()) {
      if (r.labTime === "now" || r.notified || !r.finishedAt || r.developedEarly || rollStage(r, labNow) !== "developed") continue;
      const done = { ...r, notified: true };
      labRolls.put(done);
      setLabMap(m => new Map(m).set(r.id, done));
      setImportMsg(`${r.name} is back from the lab.`);
      try {
        if (typeof Notification !== "undefined" && Notification.permission === "granted")
          new Notification("Your roll is back from the lab", { body: `${r.name} · ${r.count} frames`, tag: `kinora-roll-${r.id}` });
      } catch { /* some browsers only notify from a service worker */ }
    }
  }, [labMap, labNow]);
  const developRollNow = useCallback(async (id: string) => {
    const r = labMap.get(id); if (!r) return;
    // still being shot: frames show as they're shot from now on; otherwise it's ready this moment
    const cur = currentRoll.current();
    const next = r.finishedAt ? developNow(r, Date.now()) : { ...r, labTime: "now" as const };
    if (!r.finishedAt && cur?.id === id) currentRoll.save({ ...cur, labTime: "now" });
    await labRolls.put(next);
    setLabMap(m => new Map(m).set(id, next)); setLabNow(Date.now());
  }, [labMap]);
  const visibleItems = useMemo(() => items.filter(i => !i.rollId || !rollHidden(labMap.get(i.rollId), labNow)), [items, labMap, labNow]);
  const visibleRef = useRef(visibleItems); visibleRef.current = visibleItems;
  const diaryOpen = q.get("diary") === "1";
  const recipeOpen = q.get("recipe") === "1"; // from Home: open the photo straight onto its recipe card
  const recipeCode = q.get("rc"); // a recipe code (from /r/<code>) to put on the photo
  const openExport = q.get("export") === "1"; // from a Look page: "Get the LUT" opens Export straight away
  // Photos just imported can reach the URL a render before they reach `items`.
  const justAdded = useRef(new Set<string>());
  useEffect(() => {
    if (!photoId) { setActive(null); return; }
    if (active?.id === photoId) return;
    const it = items.find(i => i.id === photoId);
    if (it) setActive(it);
    else if (loaded && !justAdded.current.has(photoId)) navigate("/lab", { replace: true }); // deleted or unknown photo
  }, [photoId, items, loaded]); // eslint-disable-line react-hooks/exhaustive-deps

  const openPhoto = useCallback((it: GalleryItem, replace = false) => navigate(`/lab?photo=${encodeURIComponent(it.id)}`, { replace }), [navigate]);
  const back = useCallback(() => goBack(navigate, "/lab"), [navigate]);
  const closeCamera = back;

  // The editor and camera are focused tools: full screen, no tab bar.
  const focused = !!active || camera;
  useEffect(() => {
    if (focused) document.body.dataset.focusTool = "1";
    else delete document.body.dataset.focusTool;
    return () => { delete document.body.dataset.focusTool; };
  }, [focused]);

  const [importMsg, setImportMsg] = useState<string | null>(null);
  const addFiles = useCallback(async (files: File[] | Blob[], names?: string[], params: LabParams = startParams(), replaceNav = false, opts: CaptureOpts = {}) => {
    const now = Date.now();
    const added: GalleryItem[] = [];
    setImportMsg(null);
    for (const [i, f] of files.entries()) {
      const name = names?.[i] ?? ((f as File).name || "Photo");
      const id = `${now}-${i}-${Math.random().toString(36).slice(2, 7)}`;
      if (isDng(f as File)) {
        // RAW: develop from untouched sensor light, so no phone unbake; keep the highlight headroom
        try {
          setImportMsg(`Reading ${name}…`);
          const info = await readSourceInfo(f);
          const raw = await dngToImage(f);
          added.push({ id, name, created: now - i, blob: raw.blob, info, params: { ...params, unbake: 0, sourceGain: raw.gain, ...(info?.kelvin ? { sceneKelvin: info.kelvin } : {}), ...(info?.taken ? { stampDate: info.taken } : {}) } });
        } catch (e) { setImportMsg((e as Error).message || `${name} couldn't be read.`); return; }
        continue;
      }
      // Phone JPEG/HEIC files have the phone's processing baked in; ease it back by default
      const info = f.type.startsWith("image/") ? await readSourceInfo(f) : null;
      added.push({
        id, name, created: now - i, blob: f, info,
        ...(opts.rollId ? { rollId: opts.rollId, rollName: opts.rollName } : {}),
        ...(opts.diaryDate ? { diaryId: opts.diaryId ?? DIARY_ID, diaryDate: opts.diaryDate } : {}),
        params: {
          ...params, unbake: params.unbake || (/image\/(jpe?g|heic|heif)/.test(f.type) ? 0.5 : 0),
          ...(info?.gamut === "p3" ? { sourceGamut: "p3" as const } : {}),
          ...(info?.kelvin ? { sceneKelvin: info.kelvin } : {}),
          ...(info?.taken ? { stampDate: info.taken } : {}),
        },
      });
    }
    setImportMsg(null);
    for (const it of added) await gallery.put(it);
    // The diary keeps one clip a day: a new clip replaces that day's earlier one
    const days = new Set(added.map(a => a.diaryDate).filter(Boolean));
    const replaced = itemsRef.current.filter(i => i.diaryDate && days.has(i.diaryDate)).map(i => i.id);
    for (const id of replaced) await gallery.remove(id);
    setItems(prev => [...added, ...prev.filter(i => !replaced.includes(i.id))]);
    added.forEach(a => justAdded.current.add(a.id));
    if (added.length === 1 && !opts.stay) { setActive(added[0]); openPhoto(added[0], replaceNav); }
    return added;
  }, [openPhoto]);

  // /r/<code> lands here as /lab?rc=<code>: check the code, then open your latest photo (or the sample) with it
  const rcHandled = useRef(false);
  useEffect(() => {
    if (!recipeCode || photoId || !loaded || rcHandled.current) return;
    rcHandled.current = true;
    try { decodeRecipe(recipeCode); }
    catch (e) { setImportMsg(codeError(e).replace("\n", " ")); navigate("/lab", { replace: true }); return; }
    (async () => {
      let target: GalleryItem | undefined = visibleRef.current[0];
      if (!target) {
        const blob = await (await fetch(SAMPLE)).blob();
        target = (await addFiles([blob], ["Welder sample"], DEFAULT_PARAMS, false, { stay: true }))?.[0];
      }
      if (target) navigate(`/lab?photo=${encodeURIComponent(target.id)}&rc=${encodeURIComponent(recipeCode)}`, { replace: true });
    })();
  }, [recipeCode, photoId, loaded]); // eslint-disable-line react-hooks/exhaustive-deps

  // A Look page's "Use this look" / "Get the LUT" with no photo picked: your latest photo, else the sample
  const applyHandled = useRef(false);
  useEffect(() => {
    if (!applyLookId || photoId || recipeCode || !loaded || applyHandled.current) return;
    applyHandled.current = true;
    (async () => {
      let target: GalleryItem | undefined = visibleRef.current[0];
      if (!target) {
        const blob = await (await fetch(SAMPLE)).blob();
        target = (await addFiles([blob], ["Welder sample"], DEFAULT_PARAMS, false, { stay: true }))?.[0];
      }
      if (target) navigate(`/lab?photo=${encodeURIComponent(target.id)}&apply=${encodeURIComponent(applyLookId)}${openExport ? "&export=1" : ""}`, { replace: true });
    })();
  }, [applyLookId, photoId, loaded]); // eslint-disable-line react-hooks/exhaustive-deps

  // A roll's frames develop together: changing its look changes every frame
  const setRollLook = useCallback((id: string, look: string) => {
    setItems(prev => prev.map(i => {
      if (i.rollId !== id) return i;
      const next = { ...i, params: { ...i.params, ...pickLook(i.params, look) } };
      gallery.saveEdits(next.id, next.params, next.custom ?? null);
      return next;
    }));
  }, []);

  const loadSample = useCallback(async () => {
    const blob = await (await fetch(SAMPLE)).blob();
    await addFiles([blob], ["Welder sample"]);
  }, [addFiles]);

  const save = useCallback((item: GalleryItem) => {
    setItems(prev => prev.map(i => (i.id === item.id ? item : i)));
    gallery.saveEdits(item.id, item.params, item.custom ?? null);
  }, []);

  const remove = useCallback((id: string) => {
    gallery.remove(id);
    setItems(prev => prev.filter(i => i.id !== id));
  }, []);

  return (
    <div
      style={focused ? darkroom : theme}
      className={`${focused ? "darkroom " : ""}${active
        ? "fixed inset-0 z-50"
        : inShell ? "min-h-[calc(100vh-56px)]" : "min-h-screen"} flex flex-col bg-[var(--lab-bg)] text-[var(--lab-fg)] font-sans select-none`}
    >
      {camera && (
        <CameraView
          onClose={closeCamera}
          onCapture={(blob, params, opts) => { addFiles([blob], [opts?.name ?? `Shot ${new Date().toLocaleTimeString()}`], params, true, opts ?? {}); }}
          onRollDone={id => navigate(`/lab?roll=${encodeURIComponent(id)}`, { replace: true })}
        />
      )}
      {active
        ? <Editor key={active.id} item={active} onSave={save} onClose={back} applyLookId={applyLookId} applyCode={recipeCode} openRecipe={recipeOpen} openExport={openExport}
            onApplied={() => navigate(`/lab?photo=${encodeURIComponent(active.id)}`, { replace: true })} />
        : diaryOpen
          ? <DiaryView items={items.filter(i => i.diaryId === DIARY_ID)} onBack={back} onSave={(blob, params, name) => addFiles([blob], [name], params, false, { stay: true })} />
        : rollId
          ? <RollView rollId={rollId} items={items.filter(i => i.rollId === rollId)} onBack={back} onOpen={it => openPhoto(it)} onLook={look => setRollLook(rollId, look)}
              lab={labMap.get(rollId)} now={labNow} onDevelopNow={() => developRollNow(rollId)} />
        : view === "library"
          ? <ToLooks newId={newLookId} />
          : <Gallery inShell={inShell} items={visibleItems} allItems={items} lab={labMap} labNow={labNow} loaded={loaded} notice={importMsg} onOpen={it => openPhoto(it)} onAdd={files => addFiles(files)} onSample={loadSample} onRemove={remove} onLibrary={() => navigate("/looks")} onCamera={() => navigate("/lab?camera=1")} onRoll={id => navigate(`/lab?roll=${encodeURIComponent(id)}`)} onDiary={() => navigate("/lab?diary=1")} />}
    </div>
  );
}

// ---------------------------------------------------------------- gallery

function Gallery({ inShell, items, allItems, lab, labNow, loaded, notice, onOpen, onAdd, onSample, onRemove, onLibrary, onCamera, onRoll, onDiary }: {
  inShell: boolean; items: GalleryItem[]; loaded: boolean; notice?: string | null;
  /** Every item, frames of rolls still at the lab included (`items` leaves those out). */
  allItems: GalleryItem[]; lab: Map<string, LabRoll>; labNow: number;
  onOpen: (i: GalleryItem) => void; onAdd: (f: File[]) => void; onSample: () => void; onRemove: (id: string) => void; onLibrary: () => void; onCamera: () => void;
  onRoll: (id: string) => void; onDiary: () => void;
}) {
  // Rolls shot in Shoot, newest first, each opening as a contact sheet
  const rollList = useMemo(() => {
    const m = new Map<string, { id: string; name: string; count: number; latest: number }>();
    for (const i of allItems) if (i.rollId) {
      const r = m.get(i.rollId) ?? { id: i.rollId, name: i.rollName ?? "Roll", count: 0, latest: 0 };
      r.count++; r.latest = Math.max(r.latest, i.created); m.set(i.rollId, r);
    }
    return [...m.values()].sort((a, b) => b.latest - a.latest);
  }, [allItems]);
  const diaryDays = useMemo(() => new Set(allItems.filter(i => i.diaryDate).map(i => i.diaryDate)).size, [allItems]);
  const [selecting, setSelecting] = useState(false);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const groups = useMemo(() => groupByDate(items), [items]);
  // One object URL per photo, kept while the photo stays: making new URLs for every item
  // on each change (a new shot, a rename) had every tile decode its full-size original again
  const urlCache = useRef(new Map<string, { blob: Blob; url: string }>());
  const urls = useMemo(() => {
    const cache = urlCache.current, out = new Map<string, string>();
    for (const i of items) {
      let e = cache.get(i.id);
      if (!e || e.blob !== i.blob) { if (e) URL.revokeObjectURL(e.url); e = { blob: i.blob, url: URL.createObjectURL(i.blob) }; cache.set(i.id, e); }
      out.set(i.id, e.url);
    }
    for (const [id, e] of cache) if (!out.has(id)) { URL.revokeObjectURL(e.url); cache.delete(id); }
    return out;
  }, [items]);
  useEffect(() => () => { urlCache.current.forEach(e => URL.revokeObjectURL(e.url)); urlCache.current.clear(); }, []);

  const onFiles = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = [...(e.target.files ?? [])].filter(f => f.type.startsWith("image/") || f.type.startsWith("video/") || isDng(f));
    if (files.length) onAdd(files);
    e.target.value = "";
  };

  return (
    <>
      <header className="flex items-center gap-2 border-b border-[var(--lab-line)] px-[max(16px,env(safe-area-inset-left))] py-3 pt-[max(12px,env(safe-area-inset-top))]">
        <Link href="/" className="-ml-2 flex h-11 w-11 shrink-0 items-center justify-center text-[var(--lab-muted)] hover:text-[var(--lab-fg)]" aria-label="Back to Home" data-testid="lab-back"><ArrowLeft className="h-5 w-5" /></Link>
        <div className="flex min-w-0 items-baseline gap-3">
          {!inShell && <span className="studio-mark hidden sm:inline">Kinora</span>}
          {/* In the app shell its bar already holds the page's h1 */}
          {inShell
            ? <p className="truncate whitespace-nowrap text-xs font-medium text-[var(--lab-muted)]">Develop<span className="hidden sm:inline"> · Photos &amp; video</span></p>
            : <h1 className="truncate whitespace-nowrap text-xs font-medium text-[var(--lab-muted)]">Develop<span className="hidden sm:inline"> · Photos &amp; video</span></h1>}
        </div>
        <div className="ml-auto flex shrink-0 items-center gap-2">
          <button type="button" onClick={onLibrary} className="flex min-h-[44px] items-center gap-1.5 rounded-full border border-[var(--lab-line)] px-4 text-sm transition-colors duration-150 hover:border-[var(--lab-muted)]" aria-label="My looks" data-testid="lab-library">
            <Library className="h-4 w-4" /><span className="hidden sm:inline">My looks</span>
          </button>
          {items.length > 0 && (
            <PillButton onClick={() => { setSelecting(s => !s); setPicked(new Set()); }}>{selecting ? "Cancel" : "Select"}</PillButton>
          )}
          {selecting && picked.size > 0 && (
            <IconButton label={`Delete ${picked.size} photo${picked.size > 1 ? "s" : ""}`} onClick={() => { picked.forEach(onRemove); setPicked(new Set()); setSelecting(false); }}>
              <Trash2 className="h-4 w-4" />
            </IconButton>
          )}
          <label className="flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-full bg-[var(--lab-accent)] px-4 text-sm font-medium text-[var(--lab-accent-fg)] focus-within:ring-2 focus-within:ring-[var(--lab-fg)]">
            <Plus className="h-4 w-4" /> Import
            <input type="file" accept="image/*,video/*,.dng,image/x-adobe-dng" multiple className="sr-only" onChange={onFiles} data-testid="lab-import" />
          </label>
          <button type="button" onClick={onCamera} aria-label="Open camera" data-testid="lab-camera"
            className="flex min-h-[44px] items-center gap-1.5 rounded-full border border-[var(--lab-line)] px-4 text-sm transition-colors duration-150 hover:border-[var(--lab-muted)]">
            <Camera className="h-4 w-4" /><span className="hidden sm:inline">Shoot</span>
          </button>
        </div>
      </header>
      {notice && <p role="status" data-testid="lab-import-notice" className="border-b border-[var(--lab-line)] px-[max(16px,env(safe-area-inset-left))] py-2 text-xs text-[var(--lab-muted)]">{notice}</p>}

      <main className={`${inShell ? "" : "with-bottom-tabs "}flex-1 px-[max(16px,env(safe-area-inset-left))] pb-[max(24px,env(safe-area-inset-bottom))]`}>
        {loaded && allItems.length === 0 && (
          <div className="mx-auto flex max-w-md flex-col items-center gap-4 py-20 text-center">
            <span className="k-empty-art" aria-hidden>{[0, 1, 2, 3, 4].map(k => <i key={k} />)}</span>
            <p className="studio-kicker">Develop · photos &amp; video</p>
            <h2 className="text-[26px] font-normal leading-tight tracking-[-0.03em] sm:text-4xl sm:leading-none sm:tracking-[-0.04em]">Pick a photo to develop.</h2>
            <p className="text-sm text-[var(--lab-muted)]">
              Tap Import, pick a film look, then save it. You can also take the look into CapCut, Resolve and other editors.
            </p>
            <div className="flex flex-wrap justify-center gap-2">
              <PillButton onClick={onSample}>Try the sample photo</PillButton>
            </div>
            <p className=" text-xs font-medium text-[var(--lab-muted)]">Files stay on this device</p>
          </div>
        )}
        {(rollList.length > 0 || diaryDays > 0) && (
          <section className="mt-5" aria-label="Rolls and diary">
            <h2 className="mb-2 text-xs font-medium text-[var(--lab-muted)]">Rolls</h2>
            <div className="-mx-1 flex gap-2 overflow-x-auto px-1">
              {diaryDays > 0 && (
                <button type="button" onClick={onDiary} data-testid="diary-open"
                  className="flex min-h-[44px] shrink-0 items-center gap-2 rounded-full border border-[var(--lab-line)] px-4 text-sm transition-colors duration-150 hover:border-[var(--lab-muted)]">
                  <BookOpen className="h-4 w-4" />Clip diary<span className="font-mono text-xs text-[var(--lab-muted)]">{diaryDays} day{diaryDays === 1 ? "" : "s"}</span>
                </button>
              )}
              {rollList.map(r => (
                <button key={r.id} type="button" onClick={() => onRoll(r.id)} data-testid="roll-open"
                  className="flex min-h-[44px] shrink-0 items-center gap-2 rounded-full border border-[var(--lab-line)] px-4 text-sm transition-colors duration-150 hover:border-[var(--lab-muted)]">
                  <Film className="h-4 w-4" />{r.name}<span className="font-mono text-xs text-[var(--lab-muted)]">{r.count}</span>
                  {(() => {
                    const rec = lab.get(r.id), st = rollStage(rec, labNow);
                    if (st === "developed") return null;
                    return <span className="rounded-full bg-amber-500/20 px-2 py-0.5 text-xs text-[var(--lab-fg)]" data-testid="roll-in-lab">
                      {st === "lab" ? `In the lab · ${labCountdown(rec!.readyAt!, labNow)}` : "Shooting"}</span>;
                  })()}
                </button>
              ))}
            </div>
          </section>
        )}
        {groups.map(g => (
          <section key={g.label} className="mt-5">
            <h2 className="mb-2 text-xs font-medium text-[var(--lab-muted)]">{g.label}</h2>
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
                    aria-label={`${selecting ? "Select" : "Develop"} ${it.name}`}
                  >
                    {isVideo(it.blob)
                      ? <video src={`${urls.get(it.id)}#t=0.1`} muted playsInline preload="metadata" className="h-full w-full object-cover" />
                      : <SafeThumb src={urls.get(it.id)} className="h-full w-full object-cover" />}
                    {isVideo(it.blob) && <Play className="absolute right-1 bottom-1 h-3.5 w-3.5 fill-white text-white drop-shadow" />}
                    {it.params.sourceGain && <span className="absolute left-1 top-1 rounded bg-black/60 px-1.5 font-mono text-xs tracking-[0.1em] text-white">RAW</span>}
                    {it.params.look !== DEFAULT_PARAMS.look && (
                      <span className="absolute bottom-1 left-1 rounded bg-black/60 px-1.5 text-xs text-white">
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

/** Develop's tool tabs (Export opens the export sheet). */
const DEV_TABS: [Tab | "export", string, LucideIcon][] = [
  ["look", "Look", Aperture], ["light", "Light", Sun], ["color", "Color", Droplet], ["grade", "Grade", SlidersHorizontal],
  ["film", "Film", Film], ["crop", "Crop", Crop], ["export", "Export", Share],
];
/** A ±100 scrub wheel (contrast, highlights, saturation...). */
const PM100: WheelSpec = { min: -100, max: 100, step: 1, minor: 5, majorEvery: 50, def: 0, fmt: v => signed(v), lab: v => signed(v) };

/**
 * The LOOK strip: section chips, then this photo through every look in the
 * section, rendered by Kinora's engine (17³ LUT per look over a small copy).
 */
function DevLookStrip({ params, setParams, custom, thumbSrc }: {
  params: LabParams; setParams: (p: Partial<LabParams>) => void; custom: CustomLut | null; thumbSrc: SourcePixels | null;
}) {
  const currentLook = LOOKS.find(l => l.id === params.look);
  const [section, setSection] = useState<LookFilter>(() => startSection(currentLook));
  const lookPrefs = useLookPrefs();
  const looks = arrange(looksFor(section), l => lookKey.builtin(l.id), lookPrefs);
  const swatches = useMemo(() => Object.fromEntries(LOOKS.map(l => [l.id, swatchFor({ ...DEFAULT_PARAMS, look: l.id }, null)])), []);
  // Thumbnails follow exposure in 1/3-stop steps, so a slider drag doesn't redo all 150 of them on every tick
  const base = { unbake: params.unbake ?? 0, sourceGain: params.sourceGain, exposure: Math.round((params.exposure ?? 0) * 3) / 3 };
  const bk = `|${base.unbake}|${base.sourceGain ?? 1}|${base.exposure}`;
  const customKey = custom ? `custom:${custom.title}:${custom.size}:${custom.data.length}${bk}` : "";
  const jobs = useMemo<ThumbJob[]>(() => [
    { key: "neutral" + bk, params: { ...DEFAULT_PARAMS, ...base, look: "neutral" }, custom: null },
    ...(custom ? [{ key: customKey, params: { ...DEFAULT_PARAMS, ...base, look: "custom" }, custom }] : []),
    ...looks.map(l => ({ key: l.id + bk, params: { ...DEFAULT_PARAMS, ...base, look: l.id }, custom: null })),
  ], [section, bk, customKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const thumbs = useLookThumbs(thumbSrc, jobs);
  const strip = useRef<HTMLDivElement>(null);
  useEffect(() => {
    strip.current?.querySelector<HTMLElement>('[aria-checked="true"]')?.scrollIntoView({ inline: "center", block: "nearest" });
  }, [section]);
  const sections: { id: LookFilter; label: string; n: number }[] = [
    { id: "For you" as LookFilter, label: "For you", n: looksFor("For you").length },
    { id: "All" as LookFilter, label: "All", n: LOOKS.length },
    { id: "Film" as LookFilter, label: "Film", n: looksFor("Film").length },
    ...LOOK_SECTIONS.filter(s => !FILM_SECTIONS.includes(s)).map(s => ({ id: s as LookFilter, label: s, n: looksFor(s).length })),
    { id: "Seasonal" as LookFilter, label: "Seasonal", n: looksFor("Seasonal").length },
  ].filter(s => s.n > 0);
  const pick = (id: string) => { haptic(4); setParams(pickLook(params, id)); };
  // A plain function, not a component: a component defined in here is a new type on every
  // render, so React threw away and rebuilt all 150 tiles each time a thumbnail arrived
  const tile = ({ id, k, code, title, on, onClick }: { id: string; k: string; code: string; title: string; on: boolean; onClick: () => void }) => (
    <button key={id} type="button" className="dk-th" role="radio" aria-checked={on} aria-label={`${code} ${title}`} onClick={onClick} data-testid={`look-${id}`}>
      <span>{thumbs[k] ? <img src={thumbs[k]} alt="" draggable={false} /> : <span className="dk-sw">{(swatches[id] ?? ["#222", "#333", "#444"]).map((c, i) => <i key={i} style={{ background: c }} />)}</span>}</span>
      <b>{code}</b><small>{title}</small>
    </button>
  );
  return (
    <>
      <div className="dk-chips" role="radiogroup" aria-label="Look sections">
        {sections.map(s => (
          <button key={s.id} type="button" role="radio" className="dk-chip" aria-checked={section === s.id} onClick={() => setSection(s.id)}>
            {s.label} <small>{s.n}</small>
          </button>
        ))}
      </div>
      <div ref={strip} className="dk-thumbs" role="radiogroup" aria-label="Look" data-testid="look-strip">
        {tile({ id: "neutral", k: "neutral" + bk, code: "RAW", title: "Original", on: params.look === "neutral", onClick: () => pick("neutral") })}
        {custom && tile({ id: "custom", k: customKey, code: "YOURS", title: custom.title, on: params.look === "custom", onClick: () => setParams({ look: "custom" }) })}
        {looks.filter(l => l.id !== "neutral").map(l => tile({ id: l.id, k: l.id + bk, code: lookCode(l.name), title: lookTitle(l.name), on: params.look === l.id, onClick: () => pick(l.id) }))}
      </div>
    </>
  );
}

/** Develop's full texture controls (body, grain, scatter, sharpness, ageing, motion). */
function TexturePanel({ params, setParams, video }: { params: LabParams; setParams: (p: Partial<LabParams>) => void; video: boolean }) {
  return (
    <div className="grid gap-5" data-testid="lab-texture">
      <label className="flex min-h-11 items-center justify-between gap-3 text-sm">
        <span>Bypass texture</span>
        <input type="checkbox" className="h-5 w-5 accent-[var(--lab-accent)]" checked={!!params.textureBypass} onChange={e => setParams({ textureBypass: e.target.checked })} data-testid="lab-texture-bypass" />
      </label>
      <Group title="Body">
        <Slider label="Corner softness" min={0} max={1} value={params.cornerSoft ?? 0} onChange={v => setParams({ cornerSoft: v })} />
        <Slider label="Lens falloff" min={0} max={1} value={params.lensFalloff ?? 0} onChange={v => setParams({ lensFalloff: v })} />
        <Slider label="Diffusion filter" min={0} max={1} value={params.mist ?? 0} onChange={v => setParams({ mist: v })} />
        {(params.mist ?? 0) > 0 && (
          <div className="flex flex-wrap gap-2" role="group" aria-label="Diffusion filter family">
            {([["mist", "Mist"], ["black", "Black Mist"], ["glimmer", "Glimmer"], ["bloom", "Bloom"]] as const).map(([id, name]) => (
              <Chip key={id} on={(params.mistType ?? "black") === id} onClick={() => setParams({ mistType: id })}>{name}</Chip>
            ))}
          </div>
        )}
        <Slider label="Flash" min={0} max={1} value={params.flash ?? 0} onChange={v => setParams({ flash: v })} />
        <More label="More lens & filter">
          <Slider label="Barrel distortion" min={0} max={1} value={params.distortion ?? 0} onChange={v => setParams({ distortion: v })} />
          <Slider label="Lens flare" min={0} max={1} value={params.flare ?? 0} onChange={v => setParams({ flare: v })} />
          <Slider label="Diffusion spread" min={0} max={1} value={params.mistSpread ?? 0.5} defaultValue={0.5} onChange={v => setParams({ mistSpread: v })} />
          <Slider label="Soft glow filter" min={0} max={1} value={params.glow ?? 0} onChange={v => setParams({ glow: v })} />
          <Slider label="Sensor noise" min={0} max={1} value={params.noise ?? 0} onChange={v => setParams({ noise: v })} />
          <Slider label="Highlight streaks" min={0} max={1} value={params.smear ?? 0} onChange={v => setParams({ smear: v })} />
        </More>
        <label className="flex min-h-11 items-center justify-between gap-3 text-sm">
          <span>Date stamp</span>
          <input type="checkbox" className="h-5 w-5 accent-[var(--lab-accent)]" checked={!!params.dateStamp} onChange={e => setParams({ dateStamp: e.target.checked })} data-testid="lab-date-stamp" />
        </label>
        {params.dateStamp && (
          <div className="flex flex-wrap gap-2" role="group" aria-label="Date stamp corner">
            {([["br", "Bottom right"], ["bl", "Bottom left"], ["tr", "Top right"], ["tl", "Top left"]] as const).map(([id, name]) => (
              <Chip key={id} on={(params.dateCorner ?? "br") === id} onClick={() => setParams({ dateCorner: id })}>{name}</Chip>
            ))}
          </div>
        )}
        <div className="flex flex-wrap gap-2" role="group" aria-label="Frame">
          {([["none", "No frame"], ["film", "Film border"], ["print", "Print border"], ["instant", "Instant frame"]] as const).map(([id, name]) => (
            <Chip key={id} on={(params.frame ?? "none") === id} onClick={() => setParams({ frame: id })}>{name}</Chip>
          ))}
        </div>
      </Group>
      <Group title="Grain">
        <div className="flex flex-wrap gap-2" role="group" aria-label="Film gauge">
          {GAUGES.map(g => <Chip key={g.id} on={(params.gauge ?? "35") === g.id} onClick={() => setParams({ gauge: g.id as Gauge })}>{g.name}</Chip>)}
        </div>
        <div className="flex flex-wrap gap-2" role="group" aria-label="Grain structure">
          <Chip on={(params.grainType ?? "smooth") === "smooth"} onClick={() => setParams({ grainType: "smooth" })}>Smooth</Chip>
          <Chip on={params.grainType === "crystal"} onClick={() => setParams({ grainType: "crystal" })}>Crystal</Chip>
        </div>
        <Slider label="Amount" min={0} max={1} value={params.grain} onChange={v => setParams({ grain: v })} />
        <More label="More grain">
          <Slider label="Size fine-tune" min={0.5} max={3} value={params.grainSize} defaultValue={1} onChange={v => setParams({ grainSize: v })} />
          {params.grainType === "crystal" && <Slider label="Clumping" min={0} max={1} value={params.clump ?? 0} onChange={v => setParams({ clump: v })} />}
          <Slider label="In shadows" min={0} max={2} value={params.grainShadows ?? 1} defaultValue={1} onChange={v => setParams({ grainShadows: v })} />
          <Slider label="In mid-tones" min={0} max={2} value={params.grainMids ?? 1} defaultValue={1} onChange={v => setParams({ grainMids: v })} />
          <Slider label="In highlights" min={0} max={2} value={params.grainHighs ?? 1} defaultValue={1} onChange={v => setParams({ grainHighs: v })} />
          <Slider label="Print grain" min={0} max={1} value={params.printGrain ?? 0} onChange={v => setParams({ printGrain: v })} />
        </More>
      </Group>
      <Group title="Scatter">
        <Slider label="Halation" min={0} max={1} value={params.halation} onChange={v => setParams({ halation: v })} />
        <Slider label="Bloom" min={0} max={1} value={params.bloom ?? 0} onChange={v => setParams({ bloom: v })} />
        <More label="More scatter">
          <Slider label="Halation spread" min={0.2} max={1} value={params.halationRadius} defaultValue={0.5} onChange={v => setParams({ halationRadius: v })} />
          <Slider label="Halation colour" min={0} max={1} value={params.halationHue ?? 0.35} defaultValue={0.35} onChange={v => setParams({ halationHue: v })} track="linear-gradient(90deg,#d23a1e,#e9781f,#e6a52c)" />
          <Slider label="Irradiation" min={0} max={1} value={params.irradiation ?? 0} onChange={v => setParams({ irradiation: v })} />
        </More>
      </Group>
      <Group title="Sharpness">
        <Slider label="Softness" min={0} max={1} value={params.softness ?? 0} onChange={v => setParams({ softness: v })} />
        <Slider label="Edge contrast" min={0} max={1} value={params.acutance ?? 0} onChange={v => setParams({ acutance: v })} />
        <More label="More sharpness">
          <Slider label="Colour fringing" min={0} max={1} value={params.aberration ?? 0} onChange={v => setParams({ aberration: v })} />
          <Slider label="Video tape" min={0} max={1} value={params.tape ?? 0} onChange={v => setParams({ tape: v })} />
          {(params.tape ?? 0) > 0 && (
            <div className="flex flex-wrap gap-2" role="group" aria-label="On-screen text">
              {([["none", "No text"], ["date", "Date"], ["play", "Play and date"]] as const).map(([id, name]) => (
                <Chip key={id} on={(params.tapeText ?? "none") === id} onClick={() => setParams({ tapeText: id })}>{name}</Chip>
              ))}
            </div>
          )}
          <Slider label="Tape colour bleed" min={0} max={1} value={params.chromaBleed ?? 0} onChange={v => setParams({ chromaBleed: v })} />
          <Slider label="Edge colour" min={0} max={1} value={params.edgeColor ?? 0} onChange={v => setParams({ edgeColor: v })} />
          <Slider label="Layer interaction" min={0} max={1} value={params.layerInteraction ?? 0} onChange={v => setParams({ layerInteraction: v })} />
        </More>
      </Group>
      <Group title="Ageing">
        <Slider label="Vignette" min={0} max={1} value={params.vignette ?? 0} onChange={v => setParams({ vignette: v })} />
        <Slider label="Crossover" min={0} max={1} value={params.crossover ?? 0} onChange={v => setParams({ crossover: v })} />
        <More label="More ageing">
          <Slider label="Crossover direction" unit="°" min={0} max={360} step={1} value={params.crossoverHue ?? 220} defaultValue={220} onChange={v => setParams({ crossoverHue: v })} track="linear-gradient(90deg,#d33,#dd3,#3d3,#3dd,#33d,#d3d,#d33)" />
          <Slider label="Fog" min={0} max={1} value={params.fog ?? 0} onChange={v => setParams({ fog: v })} />
          <Slider label="Light leak" min={0} max={1} value={params.leak ?? 0} onChange={v => setParams({ leak: v })} />
          {(params.leak ?? 0) > 0 && (<>
            <div className="flex flex-wrap gap-2" role="group" aria-label="Light leak kind">
              <Chip on={(params.leakType ?? "glow") === "glow"} onClick={() => setParams({ leakType: "glow" })}>Glow</Chip>
              <Chip on={params.leakType === "burn"} onClick={() => setParams({ leakType: "burn", leakEdge: params.leakEdge ?? "bottom" })}>Edge burn</Chip>
              <Chip on={params.leakType === "lip"} onClick={() => setParams({ leakType: "lip", leakEdge: params.leakEdge ?? "left" })}>Canister lip</Chip>
              <Chip on={false} onClick={() => setParams({ leakSeed: 1 + Math.floor(Math.random() * 9999) })}>New roll</Chip>
            </div>
            <div className="flex flex-wrap gap-2" role="group" aria-label="Light leak edge">
              {([["bottom", "Bottom"], ["top", "Top"], ["left", "Left"], ["right", "Right"]] as const).map(([id, name]) => (
                <Chip key={id} on={params.leakEdge === id || (!params.leakEdge && params.leakType === "burn" && id === "bottom") || (!params.leakEdge && params.leakType === "lip" && id === "left")} onClick={() => setParams({ leakEdge: id })}>{name}</Chip>
              ))}
            </div>
            {(params.leakType === "burn" || params.leakType === "lip") && <Slider label="Burn depth" min={0} max={1} value={params.leakSize ?? 0.4} defaultValue={0.4} onChange={v => setParams({ leakSize: v })} />}
            {(params.leakType === "burn" || params.leakType === "lip") && <Slider label="Sprocket holes" min={0} max={1} value={params.leakSprocket ?? 0} onChange={v => setParams({ leakSprocket: v })} />}
            <Slider label="Along the edge" min={0} max={1} value={params.leakPos ?? 0.35} defaultValue={0.35} onChange={v => setParams({ leakPos: v })} />
            {video && (params.leakType === "burn" || params.leakType === "lip") && <Slider label="Burn drift" min={0} max={1} value={params.leakDrift ?? 0} onChange={v => setParams({ leakDrift: v })} />}
          </>)}
          <Slider label="Mottle" min={0} max={1} value={params.mottle ?? 0} onChange={v => setParams({ mottle: v })} />
          {video && (
            <label className="flex min-h-11 items-center justify-between gap-3 text-sm">
              <span>Hold mottle still</span>
              <input type="checkbox" className="h-5 w-5 accent-[var(--lab-accent)]" checked={!!params.mottleFreeze} onChange={e => setParams({ mottleFreeze: e.target.checked })} />
            </label>
          )}
        </More>
      </Group>
      {video && (
        <Group title="Motion">
          <Slider label="Gate weave" min={0} max={1} value={params.weave ?? 0} onChange={v => setParams({ weave: v })} />
          <Slider label="Flicker" min={0} max={1} value={params.flicker ?? 0} onChange={v => setParams({ flicker: v })} />
        </Group>
      )}
      <p className="text-xs leading-relaxed text-[var(--lab-muted)]">Body and texture run in the order they happen in a camera and on film, sized to the frame, so they look the same at any resolution. They're applied to exported photos and videos; LUT files carry colour only.</p>
    </div>
  );
}

function Editor({ item, onSave, onClose, applyLookId, applyCode, onApplied, openRecipe, openExport }: {
  item: GalleryItem; onSave: (i: GalleryItem) => void; onClose: () => void; openRecipe?: boolean; openExport?: boolean;
  /** A saved look (My looks) to apply as the photo opens. */
  applyLookId?: string | null; onApplied?: () => void;
  /** A recipe code (from a /r/ link) to apply as the photo opens. */
  applyCode?: string | null;
}) {
  useAutoTour("develop", !openExport, 1100);
  useDarkStatusBar();
  const [hist, setHist] = useState<{ params: LabParams; past: LabParams[]; future: LabParams[] }>({ params: item.params, past: [], future: [] });
  const params = hist.params;
  // Anonymous count of the first time a look goes on a photo in this browser (see lib/analytics)
  useEffect(() => { if (params.look !== item.params.look) { track("first_look_applied", { once: true }); betaStep("develop_photo"); } }, [params.look, item.params.look]);
  const lastEdit = useRef<{ key: string; at: number }>({ key: "", at: 0 });
  const [tab, setTab] = useState<Tab>("look");
  const [adv, setAdv] = useState<null | "looks" | "grade" | "texture">(null);
  const [device, setDevice] = useState<DeviceProfile>(DEVICES[0]);
  const [sheet, setSheet] = useState<"device" | "export" | null>(null);
  const [recipeName, setRecipeName] = useState<string | null>(null);
  const [custom, setCustom] = useState<CustomLut | null>(item.custom ?? null);
  // The look name, as people see it (exports, recipe cards, Home's "continue")
  const lookName = LOOKS.find(l => l.id === params.look)?.name ?? custom?.title ?? "";
  // Home's "continue where you left off" remembers this photo and its look
  useEffect(() => { recentEdit.set({ id: item.id, name: item.name, look: lookName }); }, [item.id, lookName]); // eslint-disable-line react-hooks/exhaustive-deps
  // Home's "Make a recipe card" opens the photo straight onto its card
  useEffect(() => { if (openRecipe) { setRecipeName(`${lookName || "Kinora"} look`); onApplied?.(); } }, []); // eslint-disable-line react-hooks/exhaustive-deps
  // The develop reveal: when the look changes, the photo emerges from the negative's orange mask
  const developRef = useRef<HTMLSpanElement>(null);
  const lookSig = `${params.look}|${custom?.title ?? ""}`;
  const firstLook = useRef(lookSig);
  useEffect(() => { if (lookSig !== firstLook.current) { firstLook.current = ""; develop(developRef.current, "negative", "develop"); } }, [lookSig]);
  const [showOriginal, setShowOriginal] = useState(false);
  // Before/after: a draggable split (null = off) and a latched tap-toggle that crossfades the whole frame
  const [split, setSplit] = useState<number | null>(null);
  // Histogram of the rendered preview (Light, Color, Grade tabs), re-read only when the picture changes
  const [histo, setHisto] = useState<Histogram | null>(null);
  const histKey = useRef("");
  // Crop tab: drag to move the framing, pinch or scroll to zoom
  const cropDrag = useRef<{ pts: Map<number, { x: number; y: number }>; d0: number; z0: number } | null>(null);
  const [latched, setLatched] = useState(false);
  const [badge, setBadge] = useState<"before" | "after" | null>(null);
  const beforeV = useCrossfade(latched ? 1 : 0, () => drawRef.current());
  useEffect(() => {
    if (latched) { setBadge("before"); return; }
    setBadge(b => (b ? "after" : null));
    const t = setTimeout(() => setBadge(null), 1400);
    return () => clearTimeout(t);
  }, [latched]);
  const [panelOpen, setPanelOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [srcSize, setSrcSize] = useState({ w: 0, h: 0 });
  // The photo's own size (the editor works on a smaller copy), for export sizes and estimates
  const [fullSize, setFullSize] = useState({ w: 0, h: 0 });
  const video = isVideo(item.blob);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(true);
  const [time, setTime] = useState({ t: 0, d: 0 });
  // Pay at export: the editor is all free; these plans decide which files can be made
  const { user, isLoading: authLoading } = useAuth();
  const tier = normalizeTier(user?.tier);
  const plan = TIER_CONFIG[tier];
  const freeLuts = plan.monthlyLuts >= 0;
  const lutCheck = (o: { grid: number; format: "cube" | "3dl"; log?: boolean }) => {
    const g = lutGate(tier, { ...o, used: freeLuts ? lutsUsed() : 0 });
    if (g) throw new ExportGateError(g);
  };
  // HDR clips (the iPhone default) reach WebGL already tone-mapped by the browser: say so
  const [hdrClip, setHdrClip] = useState<string | null>(null);
  useEffect(() => {
    let alive = true; setHdrClip(null);
    if (video) probeVideoColor(item.blob).then(c => { if (alive && c?.hdr) setHdrClip(c.label); });
    return () => { alive = false; };
  }, [item.blob, video]);
  const drawRef = useRef<() => void>(() => {});

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const rendererRef = useRef<LabRenderer | null>(null);
  const bitmapRef = useRef<ImageBitmap | null>(null);
  const seed = useMemo(() => Math.random() * 1000, []);
  const settleRef = useRef<number | undefined>(undefined);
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

  // Debounced save, plus a final save on close so an edit made just before "Done" isn't lost
  const latest = useRef({ params, custom });
  // After Cancel → Discard, the last render before unmount must not put the discarded edit back
  const discarded = useRef(false);
  if (!discarded.current) latest.current = { params, custom };
  useEffect(() => {
    const t = setTimeout(() => onSave({ ...item, ...latest.current }), 400);
    return () => clearTimeout(t);
  }, [params, custom]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => onSave({ ...item, ...latest.current }), []); // eslint-disable-line react-hooks/exhaustive-deps

  // Free this editor's GPU context when it closes: each opened photo gets a new
  // canvas, and browsers drop the oldest context (blanking a view) after about 16
  useEffect(() => () => {
    rendererRef.current?.gl.getExtension("WEBGL_lose_context")?.loseContext();
    rendererRef.current = null;
  }, []);

  // Load the photo (or the video's frames) into the GPU
  useEffect(() => {
    let alive = true;
    try { rendererRef.current = new LabRenderer(canvasRef.current!); }
    catch (e) { setError((e as Error).message); return; }
    if (video) {
      const v = document.createElement("video");
      const url = URL.createObjectURL(item.blob);
      v.src = url; v.muted = true; v.loop = true; v.playsInline = true; v.preload = "auto";
      videoRef.current = v;
      v.onloadeddata = () => {
        if (!alive) return;
        rendererRef.current!.setImage(v, v.videoWidth, v.videoHeight);
        setSrcSize({ w: v.videoWidth, h: v.videoHeight });
        setTime({ t: 0, d: v.duration || 0 });
      };
      v.onerror = () => setError("This video couldn't be opened. Try an MP4 (H.264) or MOV exported from your camera roll.");
      v.onplay = () => setPlaying(true); v.onpause = () => setPlaying(false);
      const stop = onEachFrame(v, () => {
        if (v.readyState < 2) return;
        rendererRef.current?.setImage(v, v.videoWidth, v.videoHeight);
        drawRef.current();
        // The scrubber only needs a few updates a second; re-rendering the editor every frame stalls playback
        setTime(x => (Math.abs(x.t - v.currentTime) >= 0.25 || x.d !== (v.duration || 0) ? { t: v.currentTime, d: v.duration || 0 } : x));
      });
      return () => { alive = false; stop(); v.pause(); v.removeAttribute("src"); v.load(); URL.revokeObjectURL(url); };
    }
    decode(item.blob, PREVIEW_MAX, item.params.sourceGamut === "p3", (w, h) => alive && setFullSize({ w, h })).then(bmp => {
      if (!alive) return;
      bitmapRef.current = bmp;
      rendererRef.current!.setImage(bmp);
      setSrcSize({ w: bmp.width, h: bmp.height });
    }).catch(() => setError("This photo couldn't be opened. Try a JPG, PNG or HEIC exported from your camera roll."));
    return () => { alive = false; bitmapRef.current?.close(); };
  }, [item.blob]); // eslint-disable-line react-hooks/exhaustive-deps

  // Track the stage size so the canvas fits any screen and rotation
  useEffect(() => {
    const el = stageRef.current; if (!el) return;
    const ro = new ResizeObserver(([e]) => setStage({ w: e.contentRect.width, h: e.contentRect.height }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // The light this photo was balanced for (metadata when present, else a rough estimate), for film white balance
  const [estK, setEstK] = useState<number | undefined>(undefined);
  useEffect(() => {
    if (!srcSize.w || params.sceneKelvin) return;
    const src = getSource(160); if (!src) return;
    const lin = new Float32Array((src.data.length / 4) * 3);
    for (let i = 0, j = 0; i < src.data.length; i += 4, j += 3) for (let k = 0; k < 3; k++) { const c = src.data[i + k] / 255; lin[j + k] = c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); }
    setEstK(estimateSceneKelvin(lin));
  }, [srcSize.w, srcSize.h]); // eslint-disable-line react-hooks/exhaustive-deps
  // Auto skin balance: this shot's measured skin hue offset (never saved with a look)
  const [skinMeasure, setSkinMeasure] = useState<SkinMeasure | null>(null);
  const [skinMask, setSkinMask] = useState(false);
  // Print Lab re-runs the film simulator (~0.2 s per change), so slider drags are
  // debounced: the preview follows once the value has rested for a moment.
  const printSig = JSON.stringify(PRINT_LAB_KEYS.map(k => params[k] ?? null));
  const [printDeb, setPrintDeb] = useState(printSig);
  useEffect(() => {
    if (printSig === printDeb) return;
    const t = setTimeout(() => setPrintDeb(printSig), 180);
    return () => clearTimeout(t);
  }, [printSig]); // eslint-disable-line react-hooks/exhaustive-deps
  const eff = useMemo(() => {
    const vals = JSON.parse(printDeb) as (string | number | null)[];
    const pl = Object.fromEntries(PRINT_LAB_KEYS.map((k, i) => [k, vals[i] ?? undefined])) as Partial<LabParams>;
    // Each photo is its own frame on the roll (and a clip keeps one shape throughout): the
    // leak's ragged shape follows the roll's seed plus this frame's
    return { ...params, ...pl, sceneKelvin: params.sceneKelvin ?? estK, skinAutoHue: skinMeasure?.offset ?? 0, leakSeed: (params.leakSeed ?? 0) + frameSeed(item.id) };
  }, [params, printDeb, estK, skinMeasure, item.id]);

  // Re-bake the LUT whenever color settings change
  const colorKey = JSON.stringify([params.exposure, params.contrast, params.highlights, params.shadows, params.temperature, params.tint, params.saturation, params.look, params.lookStrength, params.boldness, params.unbake, params.filmBalance, params.rolloff, params.skinBright, params.skinSat, params.skinTint, params.skinLine, params.skinRange, params.skinWarmth, params.grade, printDeb, eff.sceneKelvin, custom?.title]);
  const neutralLut = useMemo(() => identityLut(17), []); // the untouched source
  // The full look LUT (and the leak's headroom LUT) for the current colour settings.
  // They're baked in the colour worker, so a new look or a first film look never
  // freezes the screen; until one lands the previous look (or a quick draft) shows.
  const lookLutRef = useRef<{ key: string; data: Float32Array } | null>(null);
  const wantHead = needsHeadLut(eff);
  const headLutRef = useRef<{ key: string; data: Float32Array } | null>(null);
  const lutReady = () => lookLutRef.current?.key === colorKey && (!wantHead || headLutRef.current?.key === colorKey);
  const headFor = () => (wantHead && headLutRef.current?.key === colorKey ? { data: headLutRef.current.data, size: 33 } : null);
  /** The current look LUT, waiting for the worker if it isn't baked yet. */
  const lookLutAsync = async (): Promise<Float32Array> => {
    if (lookLutRef.current?.key === colorKey) return lookLutRef.current.data;
    const key = colorKey, { lut } = await bakeLutAsync(eff, custom, 33);
    if (key === colorKeyRef.current) lookLutRef.current = { key, data: lut };
    return lut;
  };
  const colorKeyRef = useRef(colorKey); colorKeyRef.current = colorKey;
  useEffect(() => {
    const r = rendererRef.current; if (!r) return;
    if (showOriginal) { r.setLut(neutralLut, 17, null); return; }
    if (lutReady()) { r.setLut(lookLutRef.current!.data, 33, headFor()); return; }
    // While a slider moves, a 17³ draft (7× quicker) follows the finger, but only
    // when the film table is already here: building one on this thread is what froze
    const editing = Date.now() - lastEdit.current.at < 250;
    if ((editing || !lookLutRef.current) && filmTableReady(eff)) {
      r.setLut(bakeLut(eff, custom, 17), 17, wantHead ? { data: bakeHeadLut(eff, custom, 17), size: 17 } : null);
    } else if (!lookLutRef.current) {
      r.setLut(neutralLut, 17, null); // first open of a new film look: the photo as shot, then the look
    }
    const ctl = new AbortController(), key = colorKey, effNow = eff, head = wantHead;
    const t = window.setTimeout(() => {
      bakeLutAsync(effNow, custom, 33, { head, slot: "develop", signal: ctl.signal }).then(res => {
        if (ctl.signal.aborted) return;
        lookLutRef.current = { key, data: res.lut };
        if (res.head) headLutRef.current = { key, data: res.head };
        const r2 = rendererRef.current; if (!r2) return;
        r2.setLut(res.lut, 33, res.head ? { data: res.head, size: 33 } : null);
        drawRef.current();
      }, () => { /* replaced by a newer setting */ });
    }, editing ? 150 : 0);
    return () => { clearTimeout(t); ctl.abort(); };
  }, [colorKey, showOriginal, custom, wantHead]); // eslint-disable-line react-hooks/exhaustive-deps

  // Measure where the skin lands after the look: one small copy of a photo, or a
  // few frames across a clip pooled into one value (so playback never flickers)
  const skinFrames = useRef<{ blob: Blob; frames: SourcePixels[] } | null>(null);
  const skinAutoOn = (params.skinAuto ?? 0) > 0;
  useEffect(() => {
    if (!skinAutoOn || !srcSize.w) { setSkinMeasure(null); return; }
    let alive = true;
    const t = setTimeout(async () => {
      let frames = skinFrames.current?.blob === item.blob ? skinFrames.current.frames : null;
      if (!frames) {
        frames = video ? await grabVideoFrames(item.blob, 5, 160) : (() => { const s = getSource(160); return s ? [s] : []; })();
        skinFrames.current = { blob: item.blob, frames };
      }
      if (!alive) return;
      const meter = new SkinMeter(), ss = skinSettings(params);
      const look = { data: await lookLutAsync(), size: 33 }, src = sourceLut(params);
      if (!alive) return;
      for (const f of frames) meter.add(f.data, f.width, f.height, look, src, ss);
      setSkinMeasure(meter.result(ss));
    }, 250);
    return () => { alive = false; clearTimeout(t); };
  }, [skinAutoOn, colorKey, params.skinProtect, params.skinDeep, params.skinRange, srcSize.w, srcSize.h, item.blob]); // eslint-disable-line react-hooks/exhaustive-deps

  const crop = cropRect(params, srcSize.w || 1, srcSize.h || 1);
  const orient = orientFor(params);
  const wantHisto = !adv ? (tab === "light" || tab === "color" || tab === "grade") : adv === "grade";
  const cropping = tab === "crop" && !adv;
  const outAspect = ((srcSize.w || 1) * crop[2]) / ((srcSize.h || 1) * crop[3]);

  // Fit the displayed image into the stage (inside the device frame, when one is on)
  const pad = device.frame === "none" ? 0 : 28;
  // Floating bars sit over the stage; the photo is fitted between them
  const insetTop = 14, insetBottom = video && !error ? 64 : 14;
  const availW = Math.max(1, stage.w - 24 - pad * 2), availH = Math.max(1, stage.h - insetTop - insetBottom - pad * 2);
  const dispW = Math.min(availW, availH * outAspect), dispH = dispW / outAspect;

  // One draw function, used by React updates and by every new video frame
  drawRef.current = () => {
    const r = rendererRef.current; if (!r || !srcSize.w || !dispW) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    // While a slider is moving, render the wide scatter at lower resolution; redraw in full once it settles
    const fast = Date.now() - lastEdit.current.at < 250;
    r.render({
      ...textureState(eff, { video: !!video, off: showOriginal, skinMask }), fast,
      crop, orient, device: device.id === "screen" ? null : device, seed: video ? seed + time.t * 37 : seed, clipSeed: seed, outScale: 1,
      split: split ?? undefined, before: beforeV.current,
    }, Math.round(dispW * dpr), Math.round(dispH * dpr));
    if (fast) { clearTimeout(settleRef.current); settleRef.current = window.setTimeout(() => drawRef.current(), 280); }
    else if (wantHisto && !showOriginal && split === null && !(video && playing)) {
      // Read straight after drawing (same task), so the WebGL canvas still holds the frame
      const key = `${JSON.stringify(params)}|${dispW}x${dispH}|${video ? Math.round(time.t * 4) : 0}`;
      if (key !== histKey.current) {
        histKey.current = key;
        const h = readHistogram(r.canvas, r.canvas.width, r.canvas.height);
        if (h) setHisto(h);
      }
    }
  };
  useEffect(() => {
    const id = requestAnimationFrame(() => drawRef.current());
    return () => cancelAnimationFrame(id);
  });

  // Small copy of the current photo or video frame, for reference matching
  const getSource = (edge = 512): SourcePixels | null => {
    const src: CanvasImageSource | null = videoRef.current ?? bitmapRef.current;
    if (!src || !srcSize.w) return null;
    const s = Math.min(1, edge / Math.max(srcSize.w, srcSize.h));
    const c = document.createElement("canvas"); c.width = Math.round(srcSize.w * s); c.height = Math.round(srcSize.h * s);
    const ctx = c.getContext("2d", { willReadFrequently: true })!;
    ctx.drawImage(src, 0, 0, c.width, c.height);
    return { data: ctx.getImageData(0, 0, c.width, c.height).data, width: c.width, height: c.height };
  };

  // A tiny copy of the photo, so every look in the strip can show this photo in that look
  const thumbSrc = useMemo(() => (srcSize.w ? getSource(Math.min(400, Math.round(128 * Math.max(srcSize.w, srcSize.h) / Math.min(srcSize.w, srcSize.h)))) : null), [srcSize.w, srcSize.h]); // eslint-disable-line react-hooks/exhaustive-deps

  const togglePlay = () => { const v = videoRef.current; if (!v) return; v.paused ? v.play() : v.pause(); };
  const toggleMute = () => { const v = videoRef.current; if (!v) return; v.muted = !v.muted; setMuted(v.muted); };
  const seek = (t: number) => { const v = videoRef.current; if (v) { v.currentTime = t; setTime(x => ({ ...x, t })); } };

  // A LUT for camera log footage (Resolve etc.): log in, this look, Rec.709 Gamma 2.4 out
  // In a Resolve Color Managed project (DWG timeline): DWG/Intermediate out instead, for Resolve's own output transform
  const exportLogLut = async (spaceId: string, size: number, name: string, onProgress?: (f: number) => void, project: ResolveProject = "yrgb") => {
    lutCheck({ grid: size, format: "cube", log: true });
    const space = LOG_SPACES.find(x => x.id === spaceId) ?? LOG_SPACES[0];
    rememberResolveProject(project);
    if (project === "managed") {
      const lut = await bakeLogLut(params, custom, space, size, onProgress, "dwg");
      return download(new Blob([writeLogCube(lut, size, name, space, "dwg")]), dwgCubeFileName(slug(name), space, size, slug));
    }
    rememberLogSpace(space.id);
    const lut = await bakeLogLut(params, custom, space, size, onProgress);
    const file = `${slug(name)}_${slug(shortName(space))}_to_rec709${size === 65 ? "_65" : ""}.cube`;
    return download(new Blob([writeLogCube(lut, size, name, space)]), file);
  };

  const exportFile = async (t: ExportTarget, name: string, onProgress?: (f: number) => void, opts: ExportOpts = {}) => {
    const base = slug(name);
    // The look's film table is built in the colour worker, not here (the bakes below reuse it).
    // Bounded: a worker that never answers must not hang the export — the bakes
    // below build a missing table on this thread if the pre-warm didn't land.
    await Promise.all([ensureFilmTableBounded(eff), ensureFilmTableBounded(lookOnly(params))]);
    if (t.id === "video") {
      // Free: up to the plan's length; 4K comes with Plus (fit = export at 1080p instead)
      const srcLong = Math.max(srcSize.w, srcSize.h);
      let vopts = opts.video;
      const vg = videoGate(tier, { seconds: time.d, longEdge: vopts?.size === "1080" || opts.fit ? Math.min(1920, srcLong) : srcLong });
      if (vg && !(opts.fit && vg.free)) throw new ExportGateError(vg);
      if (vg) vopts = { ...(vopts ?? { quality: "standard", tenBit: false, size: "1080" }), size: "1080" };
      opts = { ...opts, video: vopts };
      videoRef.current?.pause();
      const { blob, ext, notice, summary } = await exportVideo({
        src: item.blob, lut: bakeLut(eff, custom, 33), lutSize: 33, headLut: wantHead ? bakeHeadLut(eff, custom, 33) : null,
        state: { ...textureState(eff, { video: true }), crop: [0, 0, 1, 1], seed, orient },
        cropFor: (w, h) => cropRect(params, w, h), previewWidth: srcSize.w, onProgress,
        quality: opts.video?.quality, tenBit: opts.video?.tenBit, maxEdge: opts.video ? maxEdgeFor(opts.video) : undefined,
      });
      const file = new File([blob], `${base}.${ext}`, { type: blob.type });
      if (navigator.canShare?.({ files: [file] })) {
        try { await navigator.share({ files: [file], title: name }); return [summary, notice].filter(Boolean).join(". ") || undefined; } catch { /* fall back to download */ }
      }
      await download(blob, file.name);
      return [summary, notice].filter(Boolean).join(". ") || undefined;
    }
    if (t.id === "cube" || t.id === "cube65" || t.id === "3dl" || t.id === "xmp" || t.id === "hald") {
      lutCheck({ grid: t.id === "cube65" ? 65 : t.id === "3dl" ? 17 : 33, format: t.id === "3dl" ? "3dl" : "cube" });
      if (freeLuts) countLut();
    }
    if (t.id === "cube") return download(new Blob([writeCube(bakeLut(lookOnly(params), custom, 33), 33, name)]), `${base}.cube`);
    if (t.id === "cube65") return download(new Blob([writeCube(bakeLut(lookOnly(params), custom, 65), 65, name)]), `${base}_65.cube`);
    if (t.id === "3dl") return download(new Blob([write3dl(lookOnly(params), custom)]), `${base}.3dl`);
    if (t.id === "xmp") return download(new Blob([await writeLightroomProfile(bakeLut(lookOnly(params), custom, LR_PROFILE_SIZE), LR_PROFILE_SIZE, name)], { type: "application/rdf+xml" }), `${base}.xmp`);
    if (t.id === "hald") {
      const c = document.createElement("canvas"); c.width = c.height = 512;
      c.getContext("2d")!.putImageData(haldClut(lookOnly(params), custom), 0, 0);
      const png = await new Promise<Blob | null>(res => c.toBlob(res, "image/png"));
      if (!png) throw new Error("The HALD image couldn't be encoded.");
      return download(png, `${base}_hald.png`);
    }
    // Finished photo: full resolution (rendered in tiles, so even 48-100 MP sources keep every pixel),
    // texture and crop included, no device emulation; in the format, depth and size chosen in the sheet
    let choice: PhotoChoice = opts.photo ?? loadPhotoChoice();
    const fs = fullSize.w ? fullSize : srcSize;
    const outLong = (c: PhotoChoice) => { const o = exportSize(fs.w || 1, fs.h || 1, cropRect(params, fs.w || 1, fs.h || 1), c.size); return Math.max(o.width, o.height); };
    const deep = (c: PhotoChoice) => c.depth === 16 && FORMAT_INFO[c.format].deep;
    const pg = photoGate(tier, { longEdge: outLong(choice), deep: deep(choice) });
    if (pg && !(opts.fit && pg.free)) throw new ExportGateError(pg);
    if (pg) { // within the free tier: the largest size it allows, 8-bit
      choice = { ...choice, depth: 8, size: plan.maxExportLongEdge && outLong(choice) > plan.maxExportLongEdge ? "long2048" : choice.size };
    }
    const res = await exportPhoto({
      src: item.blob, p3: item.params.sourceGamut === "p3",
      lut: bakeLut(eff, custom, 33), lutSize: 33, headLut: wantHead ? bakeHeadLut(eff, custom, 33) : null,
      state: { ...textureState(eff), seed, orient }, cropFor: (w, h) => cropRect(params, w, h), onProgress,
    }, choice);
    const info = FORMAT_INFO[choice.format];
    const file = new File([res.blob], `${base}${fileSuffix(choice)}.${res.ext}`, { type: info.mime });
    // The stats describe the render only; the delivery outcome says what
    // actually happened to the file, so the UI never claims "Saved" for a
    // dismissed share sheet or a download the user didn't ask for.
    const stats = `${res.width} × ${res.height} · ${(res.blob.size / 1e6).toFixed(1)} MB`;
    // download() routes through the native save bridge when one is installed.
    // The bridge exists only inside the app (installNativeSave), where writing
    // to Photos needs no tap — so in the app delivery fires immediately,
    // exactly as it always has.
    const host = (window as unknown as { chromaLabSave?: HostSave }).chromaLabSave;
    const deps: DeliverDeps = {
      canShare: () => !!navigator.canShare?.({ files: [file] }),
      share: async () => { await navigator.share({ files: [file], title: name }); },
      fallback: async () => {
        await download(res.blob, file.name);
        return host ? "native-saved" : "downloaded";
      },
    };
    if (host || opts.deliverNow) {
      const outcome = await deliverFile(deps);
      const delivery: FinishedDelivery = { outcome, stats };
      return delivery;
    }
    // On the web, hold the render for a second tap: iOS only honours
    // navigator.share() inside a tap's user-activation window, and the render
    // above (seconds, longer with a dead colour worker) has long spent the
    // Export tap's window — sharing from here rejects and the download
    // fallback vanishes inside in-app webviews. The caller presents a
    // Save / Share button whose own tap calls deliver() with fresh activation.
    return prepareDelivery(deps, stats);
  };

  // Before/after export (the "Before / After" section of the export sheet)
  const exportBA = (o: BAOptions, kind: BAKind, onProgress: (f: number) => void) => {
    videoRef.current?.pause();
    return runBeforeAfter({
      kind, src: item.blob, video, base: slug(o.lookName || "kinora"),
      common: { opts: o, lut: bakeLut(eff, custom, 33), lutSize: 33, headLut: wantHead ? bakeHeadLut(eff, custom, 33) : null, state: { ...textureState(eff, { video }), seed, orient }, cropFor: (w, h) => cropRect(params, w, h), previewWidth: srcSize.w, onProgress },
      decode: b => decode(b, Math.min(4096, rendererRef.current?.gl.getParameter(rendererRef.current.gl.MAX_TEXTURE_SIZE) as number || 4096), item.params.sourceGamut === "p3"),
      download,
    });
  };

  // Crop tab: one finger moves the framing, two pinch-zoom, a mouse wheel zooms
  const cropHandlers = {
    onPointerDown: (e: React.PointerEvent<HTMLCanvasElement>) => {
      (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
      const st = cropDrag.current ?? { pts: new Map(), d0: 0, z0: params.cropZoom ?? 1 };
      st.pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (st.pts.size === 2) { const [a, b] = [...st.pts.values()]; st.d0 = Math.hypot(a.x - b.x, a.y - b.y); st.z0 = params.cropZoom ?? 1; }
      cropDrag.current = st;
    },
    onPointerMove: (e: React.PointerEvent<HTMLCanvasElement>) => {
      const st = cropDrag.current; if (!st || !st.pts.has(e.pointerId)) return;
      const prev = st.pts.get(e.pointerId)!;
      st.pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (st.pts.size >= 2) {
        const [a, b] = [...st.pts.values()]; const d = Math.hypot(a.x - b.x, a.y - b.y);
        if (st.d0 > 0) setParams({ cropZoom: Math.min(8, Math.max(1, Math.round(st.z0 * (d / st.d0) * 100) / 100)) });
        return;
      }
      // Moving the picture: drag right shows more of the left, so the crop centre moves left
      const sx = params.flipH ? -1 : 1, sy = params.flipV ? -1 : 1;
      const dx = ((e.clientX - prev.x) / Math.max(1, dispW)) * crop[2] * sx, dy = ((e.clientY - prev.y) / Math.max(1, dispH)) * crop[3] * sy;
      const cx = crop[0] + crop[2] / 2 - dx, cy = crop[1] + crop[3] / 2 - dy;
      setParams({ cropX: Math.round(Math.min(1 - crop[2] / 2, Math.max(crop[2] / 2, cx)) * 10000) / 10000, cropY: Math.round(Math.min(1 - crop[3] / 2, Math.max(crop[3] / 2, cy)) * 10000) / 10000 });
    },
    onPointerUp: (e: React.PointerEvent<HTMLCanvasElement>) => { cropDrag.current?.pts.delete(e.pointerId); if (!cropDrag.current?.pts.size) cropDrag.current = null; },
    onPointerCancel: (e: React.PointerEvent<HTMLCanvasElement>) => { cropDrag.current?.pts.delete(e.pointerId); if (!cropDrag.current?.pts.size) cropDrag.current = null; },
    onWheel: (e: React.WheelEvent<HTMLCanvasElement>) => {
      const z = params.cropZoom ?? 1;
      setParams({ cropZoom: Math.min(8, Math.max(1, Math.round(z * Math.exp(-e.deltaY * 0.0015) * 100) / 100)) });
    },
  };
  const holdOriginal = {
    onPointerDown: () => setShowOriginal(true),
    onPointerUp: () => setShowOriginal(false),
    onPointerLeave: () => setShowOriginal(false),
    onPointerCancel: () => setShowOriginal(false),
  };
  // Opened from My looks with "use this look": apply it once, then drop it from the URL.
  // A direct link can arrive before the account is ready, so wait for its first library event.
  const rev = useLibraryRevision();
  const appliedLook = useRef<string | null>(null);
  useEffect(() => {
    if (!applyLookId) { appliedLook.current = null; return; }
    if (appliedLook.current === applyLookId) return;
    if (applyLookId.startsWith("k:")) { // a Kinora built-in look, from the Looks page
      const id = applyLookId.slice(2);
      if (LOOKS.some(l => l.id === id)) { setCustom(null); setParams(pickLook(hist.params, id)); }
      appliedLook.current = applyLookId;
      onApplied?.();
      return;
    }
    let alive = true;
    library.list().then(list => {
      if (!alive) return;
      const l = list.find(x => x.id === applyLookId);
      if (l) {
        setCustom(l.custom ?? null);
        setParams(lookOnly(l.params)); // the photo keeps its own crop, unbake and source readings
        appliedLook.current = applyLookId;
        onApplied?.();
      } else if (!authLoading && !user && library.account() === null) {
        // Signed out and not on this device: there is nothing to apply.
        appliedLook.current = applyLookId;
        onApplied?.();
      }
    });
    return () => { alive = false; };
  }, [applyLookId, rev, authLoading, user]); // eslint-disable-line react-hooks/exhaustive-deps

  // Opened from a recipe link: put the code's look on this photo once, then drop it from the URL
  const [codeNote, setCodeNote] = useState<string | null>(null);
  const [composer, setComposer] = useState(false);
  const noteTimer = useRef(0);
  const flashNote = (t: string) => { setCodeNote(t); clearTimeout(noteTimer.current); noteTimer.current = window.setTimeout(() => setCodeNote(null), 3500); };
  const [copied, setCopied] = useState(() => readCopiedEdit());
  useEffect(() => {
    const on = () => setCopied(readCopiedEdit());
    window.addEventListener("kinora:copied-edit", on); window.addEventListener("storage", on);
    return () => { window.removeEventListener("kinora:copied-edit", on); window.removeEventListener("storage", on); };
  }, []);
  useEffect(() => {
    if (!applyCode) return;
    try {
      const d = decodeRecipe(applyCode);
      setCustom(null); setParams(recipePatch(hist.params, d.params));
      setCodeNote(`${LOOKS.find(l => l.id === d.look)?.name ?? "The look"} from a recipe code${d.skipped ? ". A few settings need a newer Kinora" : ""}.`);
      betaStep("develop_photo");
    } catch (e) { setCodeNote(codeError(e)); }
    onApplied?.();
    const t = setTimeout(() => setCodeNote(null), 6000);
    return () => clearTimeout(t);
  }, [applyCode]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---- Darkroom Develop (docs/design/prototype: Develop) ----
  const [shelfOpen, setShelfOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(!!openExport);
  // Export screen: the look's name is the file name; every LUT is baked here from this look
  const exportName = () => `${(params.look === "custom" ? custom?.title : LOOKS.find(l => l.id === params.look)?.name) ?? "Kinora"} look`;
  const exportLut = async (size: number, format: LutFormat) => {
    await ensureFilmTableBounded(lookOnly(params));
    // A Lightroom profile counts like a standard .cube (32 points sits inside the free 33 grid)
    lutCheck({ grid: format === "3dl" ? 17 : format === "xmp" ? 33 : size, format: format === "xmp" ? "cube" : format });
    if (freeLuts) countLut();
    const base = slug(exportName());
    if (format === "xmp") {
      const file = `${base}.xmp`;
      await download(new Blob([await writeLightroomProfile(bakeLut(lookOnly(params), custom, LR_PROFILE_SIZE), LR_PROFILE_SIZE, exportName())], { type: "application/rdf+xml" }), file);
      return file;
    }
    if (format === "3dl") { const file = `${base}.3dl`; await download(new Blob([write3dl(lookOnly(params), custom)]), file); return file; }
    const file = `${base}${size === 33 ? "" : `_${size}`}.cube`;
    await download(new Blob([writeCube(bakeLut(lookOnly(params), custom, size), size, exportName())]), file);
    return file;
  };
  const [cancelArm, setCancelArm] = useState(false);
  const [swap, setSwap] = useState(0);
  const initial = useRef({ params: item.params, custom: item.custom ?? null });
  const curName = params.look === "custom" ? custom?.title : LOOKS.find(l => l.id === params.look)?.name;
  const grade = params.grade ?? {};
  const setGrade = (patch: Partial<Grade>) => setParams({ grade: { ...(params.grade ?? {}), ...patch } });
  const pl = printLabState(params);
  const showTab = (t: Tab) => { setTab(t); setAdv(null); setSwap(s => s + 1); };
  const openAdv = (a: "looks" | "grade" | "texture") => { setAdv(a); setSwap(s => s + 1); };
  const tabIndex = DEV_TABS.findIndex(t => t[0] === tab);
  const thumbBase = { unbake: params.unbake ?? 0, sourceGain: params.sourceGain, exposure: params.exposure };
  // Cancel: close as-is when nothing changed; otherwise a second tap discards this session's edits
  const cancel = () => {
    const changed = hist.past.length > 0 || custom !== initial.current.custom;
    if (!changed) { onClose(); return; }
    if (!cancelArm) { setCancelArm(true); window.setTimeout(() => setCancelArm(false), 3000); return; }
    discarded.current = true;
    latest.current = { params: initial.current.params, custom: initial.current.custom };
    setHist({ params: initial.current.params, past: [], future: [] });
    setCustom(initial.current.custom);
    onSave({ ...item, ...latest.current });
    onClose();
  };
  const holdKeys = {
    onKeyDown: (e: React.KeyboardEvent) => { if ((e.key === " " || e.key === "Enter") && !e.repeat) { e.preventDefault(); setShowOriginal(true); } },
    onKeyUp: (e: React.KeyboardEvent) => { if (e.key === " " || e.key === "Enter") setShowOriginal(false); },
  };
  const pct = (v: number | undefined) => Math.round((v ?? 0) * 100);
  const stepNow = hist.past.length + 1, stepAll = hist.past.length + hist.future.length + 1;

  return (
    <div className="dk-dev" data-tab={tab} data-testid="develop">
      <div className="dk-dev-main">
        {/* top bar */}
        <header className="dk-dtop">
          <span className="flex gap-1.5">
            <button type="button" className={`dk-pill${cancelArm ? " is-warn" : ""}`} onClick={cancel} data-testid="lab-cancel">{cancelArm ? "Discard edits?" : "Cancel"}</button>
            <button type="button" className="dk-pill is-sq" onClick={() => setMenuOpen(true)} aria-label="More: compare, split, device preview, recipe card" data-testid="lab-more"><MoreHorizontal /></button>
          </span>
          <button type="button" className="dk-pill dk-hold" aria-pressed={showOriginal} aria-label="Hold to compare with the original" data-testid="lab-hold"
            {...holdOriginal} {...holdKeys} onContextMenu={e => e.preventDefault()}>
            <Eye /><span className="dk-hold-l">Hold to compare</span><span className="dk-hold-s">Compare</span>
          </button>
          <button type="button" className="dk-pill is-amber" onClick={onClose} data-testid="lab-done">Done</button>
        </header>

        {/* the photo */}
        <div ref={stageRef} className="dk-stage">
          {error ? <p className="absolute inset-0 flex items-center justify-center px-6 text-center text-sm text-[var(--lab-muted)]">{error}</p> : (
            <div className="absolute inset-x-0 flex items-center justify-center" style={{ top: insetTop, bottom: insetBottom }}>
              <DeviceFrame frame={device.frame} w={dispW} h={dispH}>
                <div className="dk-fwrap" style={{ width: dispW, height: dispH }}>
                  <canvas
                    ref={canvasRef}
                    style={{ width: dispW, height: dispH }}
                    className="block touch-none"
                    {...(cropping ? cropHandlers : holdOriginal)}
                    aria-label={`${video ? "Video" : "Photo"} preview, ${curName ?? "no look"}. Press and hold to see the original.`}
                  />
                  <span ref={developRef} className="k-develop" aria-hidden data-testid="lab-develop" />
                  {split !== null && <SplitOverlay value={split} onChange={setSplit} />}
                  {showOriginal && <span className="dk-code dk-otag">Original</span>}
                  {cropping && <span className="dk-cgrid" aria-hidden="true" />}
                  {device.frame === "none" && <><span className="dk-corner a" /><span className="dk-corner b" /><span className="dk-corner c" /><span className="dk-corner d" /></>}
                </div>
              </DeviceFrame>
            </div>
          )}
          {badge && !showOriginal && <CompareBadge before={badge === "before"} />}
          {wantHisto && histo && !error && <HistoBadge h={histo} />}
          {device.id !== "screen" && !showOriginal && !badge && (
            <span className="dk-code pointer-events-none absolute left-1/2 top-2 -translate-x-1/2">Simulating {device.name}</span>
          )}
          {codeNote && <p role="status" data-testid="lab-code-note" className="dk-note whitespace-pre-line">{codeNote}</p>}
          {hdrClip && (
            <p role="status" data-testid="lab-hdr-note" className="dk-note text-left">
              <strong className="font-medium">{hdrClip}.</strong> {HDR_VIDEO_NOTE.replace(/^This is an HDR clip \(iPhone records HDR by default\)\. /, "")}
            </p>
          )}
          {video && !error && (
            <div className="glass absolute inset-x-3 bottom-2 mx-auto flex max-w-xl items-center gap-2 rounded-full px-2 py-1">
              <IconButton glass label={playing ? "Pause" : "Play"} onClick={togglePlay} testId="lab-play">{playing ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}</IconButton>
              <span className="w-10 text-right font-mono text-xs tabular-nums text-[#d4d4d8]">{fmtTime(time.t)}</span>
              <input type="range" aria-label="Seek" min={0} max={time.d || 0} step={0.01} value={time.t} onChange={e => seek(Number(e.target.value))}
                className="lab-range min-w-0 flex-1" style={{ "--to": `${time.d ? (time.t / time.d) * 100 : 0}%` } as React.CSSProperties} />
              <span className="w-10 font-mono text-xs tabular-nums text-[#d4d4d8]">{fmtTime(time.d)}</span>
              <IconButton glass label={muted ? "Unmute" : "Mute"} onClick={toggleMute}>{muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}</IconButton>
            </div>
          )}
        </div>

        {/* LCD, undo / redo, step */}
        <div className="dk-tools">
          <span className="dk-lcd" data-testid="lab-look-code"><i>LOOK</i><b>{lookCode(curName)}</b></span>
          <span className="dk-sp" />
          <button type="button" className="dk-arc" onClick={undo} disabled={!hist.past.length} aria-label="Undo" data-testid="lab-undo"><Undo2 /></button>
          <button type="button" className="dk-arc" onClick={redo} disabled={!hist.future.length} aria-label="Redo" data-testid="lab-redo"><Redo2 /></button>
          <span className="dk-lcd" aria-live="polite"><i>STEP</i><b key={stepNow} className="dk-flash">{stepNow}/{stepAll}</b></span>
        </div>
      </div>

      {/* controls */}
      <section className={`dk-panel${panelOpen || adv ? " is-tall" : ""}`} aria-label="Develop controls">
        <button type="button" className="dk-grabber" aria-expanded={panelOpen || !!adv} aria-label={panelOpen ? "Show less of the controls" : "Show more of the controls"}
          onClick={() => { if (adv) setAdv(null); else setPanelOpen(o => !o); }}><span /></button>
        <div key={swap} className={`dk-pbody${swap ? " is-swap" : ""}`} role="tabpanel">
          {adv ? (
            <div className="dk-adv">
              <div className="dk-phead">
                <button type="button" className="dk-back" onClick={() => { setAdv(null); setSwap(s => s + 1); }} data-testid="lab-adv-back"><ChevronLeft /> Back</button>
                <span className="dk-ln">{adv === "looks" ? "Look tools" : adv === "grade" ? "Full grade" : "Film & texture"}</span>
              </div>
              {adv === "looks" && <LooksPanel params={params} setParams={setParams} custom={custom} setCustom={setCustom} getSource={getSource} thumbSrc={thumbSrc} />}
              {adv === "grade" && (
                <GradePanel params={params} setParams={setParams} skin={{ mask: skinMask, setMask: setSkinMask, measure: skinMeasure }} lightNotes={<>
                  <p className="text-xs leading-relaxed text-[var(--lab-muted)]" data-testid="lab-film-balance-note">{
                    LOOKS.find(l => l.id === params.look)?.sim
                      ? `Film white balance: film can't white-balance, so tungsten stocks shot in daylight go teal and daylight stocks under lamps go orange. 100% renders it as the film and a lab scan would${eff.sceneKelvin ? ` (light here: about ${Math.round(eff.sceneKelvin / 100) * 100} K${params.sceneKelvin ? ", from the photo's metadata" : ", estimated"})` : ""}.`
                      : "Film white balance works with the Film looks."
                  }</p>
                  <Slider label="Undo phone processing" min={0} max={1} value={params.unbake ?? 0} onChange={v => setParams({ unbake: v })} percent />
                  <p className="text-xs leading-relaxed text-[var(--lab-muted)]">{sourceNote(item.blob)}</p>
                  {item.info && describeSource(item.info) && (
                    <p className="text-xs leading-relaxed text-[var(--lab-muted)]" data-testid="lab-source-info">
                      <span className="text-[var(--lab-fg)]">Info</span> · {describeSource(item.info)}
                      {item.info.gamut === "p3" && " · wide colour kept for the film"}
                      {item.info.gainMap && ". The HDR highlight data in this photo isn't used on the web yet (the iPhone app will)."}
                    </p>
                  )}
                </>} />
              )}
              {adv === "texture" && <>
                <PrintSection params={params} setParams={setParams} />
                <TexturePanel params={params} setParams={setParams} video={video} />
              </>}
            </div>
          ) : <>
            {tab === "look" && <>
              <div className="dk-phead">
                <span className="dk-eb">Look</span>
                <button type="button" className="dk-reset is-amber" onClick={() => setShelfOpen(true)} data-testid="lab-film-view">Film view</button>
                <span className="dk-ln">{curName ?? "Original"}</span>
              </div>
              <DevLookStrip params={params} setParams={setParams} custom={custom} thumbSrc={thumbSrc} />
              <TickWheel label="Strength" unit="%" testId="wheel-strength" value={pct(params.lookStrength)}
                spec={{ min: 0, max: 100, step: 1, minor: 2, majorEvery: 25, def: 100, unitText: "percent" }}
                onChange={v => setParams({ lookStrength: v / 100 })} />
              <p className="dk-foot">Strength blends the look's render over the original. Every thumbnail is your photo through Kinora's engine.</p>
              <button type="button" className="dk-more" onClick={() => openAdv("looks")} data-testid="lab-more-looks">
                <span>More look tools<small>Boldness, save to My looks, match from photos, import a .cube, recipe codes</small></span><ChevronRight />
              </button>
            </>}
            {tab === "light" && <>
              <div className="dk-phead">
                <span className="dk-eb">Light</span>
                <button type="button" className="dk-reset" style={{ marginLeft: "auto" }} onClick={() => setParams({ exposure: 0, contrast: 0, highlights: 0, shadows: 0 })}>Reset</button>
              </div>
              <TickWheel label="Exposure" unit="EV" testId="wheel-exposure" value={params.exposure}
                spec={{ min: -2, max: 2, step: 0.05, minor: 0.1, majorEvery: 1, def: 0, fmt: v => signed(v, 2), lab: v => signed(v), unitText: "stops" }}
                onChange={v => setParams({ exposure: v })} />
              <TickWheel label="Contrast" value={pct(params.contrast)} spec={{ ...PM100 }} onChange={v => setParams({ contrast: v / 100 })} />
              <TickWheel label="Highlights" value={pct(params.highlights)} spec={{ ...PM100 }} onChange={v => setParams({ highlights: v / 100 })} />
              <TickWheel label="Shadows" value={pct(params.shadows)} spec={{ ...PM100 }} onChange={v => setParams({ shadows: v / 100 })} />
              <button type="button" className="dk-more" onClick={() => openAdv("grade")} data-testid="lab-more-grade">
                <span>Full grade<small>Wheels, tone, HSL, curves, skin, Print Lab, finish</small></span><ChevronRight />
              </button>
            </>}
            {tab === "color" && <>
              <div className="dk-phead">
                <span className="dk-eb">Color</span>
                <button type="button" className="dk-reset" style={{ marginLeft: "auto" }} onClick={() => { setParams({ saturation: 0, tint: 0 }); setGrade({ fade: 0 }); }}>Reset</button>
              </div>
              <TickWheel label="Saturation" value={pct(params.saturation)} spec={{ ...PM100 }} onChange={v => setParams({ saturation: v / 100 })} />
              <TickWheel label="Tint · G / M" value={pct(params.tint)} spec={{ ...PM100, lab: v => (v < 0 ? `G${-v}` : v > 0 ? `M${v}` : "0") }} onChange={v => setParams({ tint: v / 100 })} />
              <TickWheel label="Fade · matte blacks" unit="%" value={pct(grade.fade)} spec={{ min: 0, max: 100, step: 1, minor: 2, majorEvery: 25, def: 0, unitText: "percent" }} onChange={v => setGrade({ fade: v / 100 })} />
              <button type="button" className="dk-more" onClick={() => openAdv("grade")}>
                <span>Full grade<small>Wheels, vibrance, HSL, split toning, curves, skin</small></span><ChevronRight />
              </button>
            </>}
            {tab === "film" && <>
              <div className="dk-phead">
                <span className="dk-eb">Film</span>
                <span className="dk-ln">{lookCode(curName)} · grain {pct(params.grain)}% · halation {pct(params.halation)}%</span>
              </div>
              <button type="button" className="dk-more" onClick={() => setShelfOpen(true)} data-testid="lab-load-film">
                <span>Load film<small>{familyOf(params.look) ? `${lookCode(curName)} ${lookTitle(curName)} is loaded. Pick another stock.` : "Pick a film stock from the shelf"}</small></span><ChevronRight />
              </button>
              <TickWheel label="Grain" unit="%" value={pct(params.grain)} spec={{ min: 0, max: 100, step: 1, minor: 2, majorEvery: 25, def: 0, unitText: "percent" }} onChange={v => setParams({ grain: v / 100 })} />
              <TickWheel label="Halation" unit="%" value={pct(params.halation)} spec={{ min: 0, max: 100, step: 1, minor: 2, majorEvery: 25, def: 0, unitText: "percent" }} onChange={v => setParams({ halation: v / 100 })} />
              <TickWheel label="Push / pull" unit="EV" disabled={!pl} value={pl?.push ?? 0}
                spec={{ min: -1, max: 2, step: 1, values: [-1, 0, 1, 2], def: 0, fmt: v => signed(v), lab: v => (v === 0 ? "Normal" : signed(v)), len: 300, unitText: "stops" }}
                onChange={v => setParams({ push: v })} />
              {!pl && <p className="dk-foot">Push and pull develop a film stock: load one from the shelf to use them.</p>}
              <TickWheel label="Temp" value={pct(params.temperature)} spec={{ ...PM100, lab: v => (v < 0 ? `Cool ${-v}` : v > 0 ? `Warm ${v}` : "0") }} onChange={v => setParams({ temperature: v / 100 })} />
              <button type="button" className="dk-more" onClick={() => openAdv("texture")} data-testid="lab-more-film">
                <span>Film &amp; texture<small>Negative and print, bleach bypass, grain structure, bloom, leaks, frames</small></span><ChevronRight />
              </button>
              <p className="dk-foot">Grain and halation render in the film engine on photos and video; LUT files carry colour only.</p>
            </>}
            {tab === "grade" && <GradeTab params={params} setParams={setParams} hist={histo} onFull={() => openAdv("grade")} />}
            {tab === "crop" && <>
              <div className="dk-phead">
                <span className="dk-eb">Crop</span>
                <button type="button" className="dk-reset" style={{ marginLeft: "auto" }} data-testid="crop-reset"
                  onClick={() => setParams({ aspect: "original", cropZoom: undefined, cropX: undefined, cropY: undefined, cropTurn: undefined, straighten: undefined, flipH: undefined, flipV: undefined })}>Reset</button>
              </div>
              <div className="dk-asp" role="radiogroup" aria-label="Aspect ratio">
                {ASPECTS.map(a => {
                  const turned = !!params.cropTurn && a.ratio !== null && a.ratio !== 1;
                  const name = turned ? a.name.split(":").reverse().join(":") : a.name;
                  return <button key={a.id} type="button" role="radio" className="dk-chip" aria-checked={(params.aspect ?? "original") === a.id}
                    onClick={() => setParams({ aspect: a.id, cropZoom: undefined, cropX: undefined, cropY: undefined })}>{name}</button>;
                })}
              </div>
              <div className="dk-cropbtns">
                <button type="button" className="dk-chip" aria-pressed={!!params.cropTurn} disabled={!ASPECTS.find(a => a.id === params.aspect)?.ratio || params.aspect === "1:1"}
                  onClick={() => setParams({ cropTurn: !params.cropTurn || undefined, cropX: undefined, cropY: undefined })} data-testid="crop-turn"><RectangleVertical /> Portrait / landscape</button>
                <button type="button" className="dk-chip" aria-pressed={!!params.flipH} onClick={() => setParams({ flipH: !params.flipH || undefined })} aria-label="Flip horizontally" data-testid="crop-flip-h"><FlipHorizontal2 /></button>
                <button type="button" className="dk-chip" aria-pressed={!!params.flipV} onClick={() => setParams({ flipV: !params.flipV || undefined })} aria-label="Flip vertically" data-testid="crop-flip-v"><FlipVertical2 /></button>
              </div>
              <TickWheel label="Straighten" unit="°" testId="wheel-straighten" value={params.straighten ?? 0}
                spec={{ min: -15, max: 15, step: 0.1, minor: 0.5, majorEvery: 5, def: 0, fmt: v => signed(v, 1), lab: v => `${signed(v)}°`, unitText: "degrees" }}
                onChange={v => setParams({ straighten: Math.abs(v) < 0.05 ? undefined : v })} />
              <TickWheel label="Zoom" unit="%" testId="wheel-crop-zoom" value={Math.round((params.cropZoom ?? 1) * 100)}
                spec={{ min: 100, max: 400, step: 1, minor: 10, majorEvery: 100, def: 100, unitText: "percent" }}
                onChange={v => setParams({ cropZoom: v <= 100 ? undefined : v / 100 })} />
              <p className="dk-foot">Drag the picture to move the crop; pinch or scroll to zoom. The crop, straighten and flips apply to exported photos and video, and never to saved looks or LUTs.</p>
            </>}
          </>}
        </div>
        <div className="dk-dtabs" role="tablist" aria-label="Develop tools" style={{ "--i": Math.max(0, tabIndex), "--n": DEV_TABS.length } as React.CSSProperties}>
          <span className="dk-dtabi" aria-hidden="true" />
          {DEV_TABS.map(([id, label, Icon]) => (
            <button key={id} type="button" role="tab" className="dk-dtab" aria-selected={id === tab && !adv} data-testid={id === "export" ? "lab-export" : `dtab-${id}`}
              onClick={() => { if (id === "export") setExportOpen(true); else showTab(id); }}>
              <Icon /><span>{label}</span>
            </button>
          ))}
        </div>
      </section>

      {exportOpen && (
        <ExportScreen lookName={curName ?? "Original"} code={lookCode(curName)} strength={Math.round((params.lookStrength ?? 1) * 100)}
          video={video} fullSize={video ? srcSize : fullSize} params={params} custom={custom} thumbSrc={thumbSrc}
          onLut={exportLut}
          onLog={(spaceId, size, onProgress, project) => exportLogLut(spaceId, size, exportName(), onProgress, project)}
          onFinished={(onProgress, o) => exportFile(EXPORT_TARGETS.find(t => t.id === (video ? "video" : "photo"))!, exportName(), onProgress, { fit: o?.fit })}
          onMore={() => { setExportOpen(false); setSheet("export"); }}
          onClose={() => setExportOpen(false)}
          onShareCard={() => { setExportOpen(false); setRecipeName(`${curName || "Kinora"} look`); }} />
      )}

      <FilmShelf open={shelfOpen} onOpenChange={setShelfOpen} current={params.look} currentId={item.id} thumbSrc={thumbSrc} base={thumbBase}
        onLoad={id => { setCustom(null); setParams(pickLook(params, id)); }} />

      {menuOpen && (
        <Sheet title="Edit and compare" onClose={() => setMenuOpen(false)}>
          <div className="grid gap-1.5">
            <button type="button" className="rounded-[10px] border border-[var(--lab-line)] px-3 py-2.5 text-left" data-testid="lab-copy-edit"
              onClick={() => { copyEdit(params, custom, curName ?? item.name); setMenuOpen(false); flashNote("Edit copied. Paste it on another photo, or on many at once from Library › Select."); }}>
              <div className="text-sm font-medium">Copy edit</div><div className="text-xs text-[var(--lab-muted)]">The look and grade, without this photo's crop</div>
            </button>
            {!video && (
              <button type="button" className="rounded-[10px] border border-[var(--lab-line)] px-3 py-2.5 text-left" data-testid="lab-post-community"
                onClick={() => { setMenuOpen(false); setComposer(true); }}>
                <div className="flex items-center gap-1.5 text-sm font-medium"><Users className="h-4 w-4" aria-hidden /> Post to community</div><div className="text-xs text-[var(--lab-muted)]">Share this edit with its look. Only this photo uploads, without its location.</div>
              </button>
            )}
            {copied && (
              <button type="button" className="rounded-[10px] border border-[var(--lab-line)] px-3 py-2.5 text-left" data-testid="lab-paste-edit"
                onClick={() => { setCustom(copied.custom); setParams(pastePatch(params, copied)); setMenuOpen(false); flashNote(`Pasted the edit from ${copied.from}. Undo puts yours back.`); }}>
                <div className="text-sm font-medium">Paste edit</div><div className="text-xs text-[var(--lab-muted)]">From {copied.from}. Keeps this photo's crop.</div>
              </button>
            )}
            <button type="button" className="rounded-[10px] border border-[var(--lab-line)] px-3 py-2.5 text-left" onClick={() => { setLatched(l => !l); setMenuOpen(false); }} data-testid="lab-compare">
              <div className="text-sm font-medium">{latched ? "Show the edit" : "Show the original"}</div><div className="text-xs text-[var(--lab-muted)]">Switch between before and after</div>
            </button>
            <button type="button" className="rounded-[10px] border border-[var(--lab-line)] px-3 py-2.5 text-left" onClick={() => { setSplit(v => (v === null ? 0.5 : null)); setMenuOpen(false); }} data-testid="lab-split">
              <div className="text-sm font-medium">{split === null ? "Split view" : "End split view"}</div><div className="text-xs text-[var(--lab-muted)]">Drag a line between before and after</div>
            </button>
            <button type="button" className="rounded-[10px] border border-[var(--lab-line)] px-3 py-2.5 text-left" onClick={() => { setMenuOpen(false); setSheet("device"); }} data-testid="lab-device">
              <div className="text-sm font-medium">Preview on a device</div><div className="text-xs text-[var(--lab-muted)]">{device.name}</div>
            </button>
            <button type="button" className="rounded-[10px] border border-[var(--lab-line)] px-3 py-2.5 text-left" onClick={() => { setMenuOpen(false); setRecipeName(`${curName || "Kinora"} look`); }} data-testid="lab-recipe">
              <div className="text-sm font-medium">Recipe card</div><div className="text-xs text-[var(--lab-muted)]">What's inside this edit, as a picture to share</div>
            </button>
            <button type="button" className="rounded-[10px] border border-[var(--lab-line)] px-3 py-2.5 text-left" onClick={() => { setMenuOpen(false); setTimeout(() => tours.start("develop"), 250); }} data-testid="lab-tips">
              <div className="text-sm font-medium">Show Develop tips</div><div className="text-xs text-[var(--lab-muted)]">Looks, the strength wheel, hold to compare, Export</div>
            </button>
          </div>
        </Sheet>
      )}

      {sheet === "device" && (
        <Sheet title="Preview on a device" onClose={() => setSheet(null)}>
          <p className="mb-3 text-xs text-[var(--lab-muted)]">An approximation of how each screen or surface typically renders the same file. Your export doesn't change.</p>
          <div className="grid gap-1.5">
            {DEVICES.map(d => (
              <button key={d.id} type="button" onClick={() => { setDevice(d); setSheet(null); }}
                className={`rounded-[10px] border px-3 py-2.5 text-left ${device.id === d.id ? "border-[var(--lab-accent)] bg-[var(--lab-raised)]" : "border-[var(--lab-line)]"}`}>
                <div className="text-sm font-medium">{d.name}</div>
                <div className="text-xs text-[var(--lab-muted)]">{d.note}</div>
              </button>
            ))}
          </div>
        </Sheet>
      )}
      <PostComposer open={composer} onClose={() => setComposer(false)} original={item.blob}
        look={LOOKS.some(l => l.id === params.look) ? params.look : null} lookName={curName ?? null}
        recipe={(() => { try { return LOOKS.some(l => l.id === params.look) ? encodeRecipe(params) : null; } catch { return null; } })()}
        render={async () => {
          // The edit as it exports (colour, crop, texture), at Instagram size; the server strips metadata
          await ensureFilmTable(eff);
          const res = await exportPhoto({
            src: item.blob, p3: item.params.sourceGamut === "p3",
            lut: bakeLut(eff, custom, 33), lutSize: 33, headLut: wantHead ? bakeHeadLut(eff, custom, 33) : null,
            state: { ...textureState(eff), seed, orient }, cropFor: (w, h) => cropRect(params, w, h),
          }, { format: "jpeg", quality: 0.9, depth: 8, tiffDeflate: true, size: "long2048" });
          return res.blob;
        }} />

      {recipeName !== null && (
        <RecipeSheet name={recipeName} params={params} custom={custom} kind="edit" onClose={() => setRecipeName(null)}
          photo={{ key: `edit:${item.id}`, name: item.name, alt: item.name, src: item.blob, base: {}, galleryId: item.id }} />
      )}
      {sheet === "export" && <ExportSheet onRecipe={n => { setSheet(null); setRecipeName(n); }} srcFull={video ? srcSize : fullSize} crop={cropRect(params, (video ? srcSize : fullSize).w || 1, (video ? srcSize : fullSize).h || 1)} onLogExport={exportLogLut} onKinora={n => download(new Blob([writeKinora({ name: n, params: lookOnly(params), custom }, lastLogSpace().id)], { type: "application/json" }), `${slug(n)}.kinora`)} video={video} defaultName={`${LOOKS.find(l => l.id === params.look)?.name ?? custom?.title ?? "Kinora"} look`} onExport={exportFile} onClose={() => setSheet(null)}>
        <BeforeAfterExport video={video} lookName={LOOKS.find(l => l.id === params.look)?.name ?? custom?.title ?? "After"} duration={time.d} busy={false} run={exportBA} />
      </ExportSheet>}
    </div>
  );
}

// ---------------------------------------------------------------- panels

function LookTile({ name, sub, thumb, swatch, on, onClick, title }: { name: string; sub?: string; thumb?: string; swatch: string[]; on: boolean; onClick: () => void; title?: string }) {
  return (
    <button type="button" onClick={onClick} aria-pressed={on} title={title ?? name}
      className="group w-[84px] shrink-0 text-left">
      <div className={`k-grain relative h-[84px] w-[84px] overflow-hidden rounded-[12px] ring-offset-2 ring-offset-[var(--lab-panel)] transition-shadow duration-150 ${on ? "ring-2 ring-[var(--lab-accent)]" : "ring-1 ring-[var(--lab-line)] group-hover:ring-[var(--lab-muted)]"}`}>
        {thumb
          ? <img src={thumb} alt="" className="h-full w-full object-cover" draggable={false} />
          : <div className="flex h-full">{swatch.map((c, i) => <span key={i} className="flex-1" style={{ background: c }} />)}</div>}
      </div>
      <div className={`mt-1.5 line-clamp-2 text-xs font-medium leading-tight ${on ? "text-[var(--lab-fg)]" : "text-[var(--lab-muted)] group-hover:text-[var(--lab-fg)]"}`}>{name}</div>
      {sub && <div className="truncate text-xs text-[var(--lab-muted)]">{sub}</div>}
    </button>
  );
}

function LooksPanel({ params, setParams, custom, setCustom, getSource, thumbSrc }: {
  params: LabParams; setParams: (p: Partial<LabParams>) => void; custom: CustomLut | null; setCustom: (c: CustomLut | null) => void;
  getSource: (edge?: number) => SourcePixels | null; thumbSrc: SourcePixels | null;
}) {
  const [msg, setMsg] = useState<string | null>(null);
  const swatches = useMemo(() => Object.fromEntries(LOOKS.map(l => [l.id, swatchFor({ ...DEFAULT_PARAMS, look: l.id }, null)])), []);
  // Show the section holding the current look; the chips switch sections.
  const currentLook = LOOKS.find(l => l.id === params.look);
  const [section, setSection] = useState<LookFilter>(() => startSection(currentLook));
  const [saved, setSaved] = useState<SavedLook[]>([]);
  const [saving, setSaving] = useState(false);
  const [learning, setLearning] = useState(false);
  // Home's "Analyze a look" card opens straight into the analyzer
  const [analyzing, setAnalyzing] = useState(() => new URLSearchParams(window.location.search).get("analyze") === "1");
  const rev = useLibraryRevision();
  useEffect(() => { library.list().then(setSaved); }, [rev]);
  // Hidden looks stay out of the strip; favourites come first (managed on the Looks page)
  const lookPrefs = useLookPrefs();
  const sectionLooks = arrange(looksFor(section), l => lookKey.builtin(l.id), lookPrefs);
  const shownSaved = arrange(saved, l => lookKey.saved(l.id), lookPrefs);
  // Thumbnails show this photo through each look's colour only (no texture), on the photo's own base settings
  // Thumbnails follow exposure in 1/3-stop steps, so a slider drag doesn't redo all 150 of them on every tick
  const base = { unbake: params.unbake ?? 0, sourceGain: params.sourceGain, exposure: Math.round((params.exposure ?? 0) * 3) / 3 };
  const bk = `|${base.unbake}|${base.sourceGain ?? 1}|${base.exposure}`;
  const customKey = custom ? `custom:${custom.title}:${custom.size}:${custom.data.length}${bk}` : "";
  const thumbJobs = useMemo<ThumbJob[]>(() => [
    ...sectionLooks.map(l => ({ key: l.id + bk, params: { ...DEFAULT_PARAMS, ...base, look: l.id }, custom: null })),
    ...(custom ? [{ key: customKey, params: { ...DEFAULT_PARAMS, ...base, look: "custom" }, custom }] : []),
    ...saved.map(l => ({ key: `saved:${l.id}${bk}`, params: { ...DEFAULT_PARAMS, ...l.params, ...base, grain: 0, halation: 0 }, custom: l.custom ?? null })),
  ], [section, customKey, saved, bk]); // eslint-disable-line react-hooks/exhaustive-deps
  const thumbs = useLookThumbs(thumbSrc, thumbJobs);

  const applySaved = (l: SavedLook) => {
    // Crop, unbake and source readings belong to the photo, not the look.
    setCustom(l.custom ?? null);
    setParams(lookOnly(l.params));
    setMsg(`Applied ${l.name}.`);
  };

  const onReference = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0]; e.target.value = "";
    if (!f) return;
    try {
      setMsg("Reading the reference…");
      const src = getSource()?.data;
      if (!src) throw new Error("Open a photo or video first, then pick a reference.");
      const bmp = await createImageBitmap(f, { resizeWidth: 512, resizeQuality: "medium" });
      const c = document.createElement("canvas"); c.width = bmp.width; c.height = bmp.height;
      const ctx = c.getContext("2d", { willReadFrequently: true })!; ctx.drawImage(bmp, 0, 0); bmp.close();
      const ref = imageStats(ctx.getImageData(0, 0, c.width, c.height).data);
      // Measure the source as the neutral base develops it, because the match sits on top of that
      const base = imageStats(src, px => transform(px, { ...DEFAULT_PARAMS, look: "neutral", unbake: params.unbake, sourceGain: params.sourceGain }, null));
      const name = `Match: ${f.name.replace(/\.[^.]+$/, "")}`;
      setCustom(matchLut(base, ref, name));
      setParams({ look: "custom", lookStrength: 1 });
      setMsg(`${name}. Lower the strength if it's too strong, or export it as a LUT.`);
    } catch (err) { setMsg((err as Error).message || "That image couldn't be read."); }
  };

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
      {shownSaved.length > 0 && (
        <div className="grid gap-2">
          <div className="flex items-baseline justify-between gap-2">
            <p className="text-[13px] font-medium">My looks</p>
            <Link href="/looks" className="text-xs text-[var(--lab-muted)] underline hover:text-[var(--lab-fg)]" data-testid="lab-manage-looks">Manage looks</Link>
          </div>
          <div className="-mx-1 flex gap-3 overflow-x-auto px-1 pb-1">
            {shownSaved.map(l => (
              <LookTile key={l.id} name={l.name} sub={l.category} title={`${l.name} · ${l.category}`} thumb={thumbs[`saved:${l.id}${bk}`]}
                swatch={swatchFor(l.params, l.custom ?? null)} on={false} onClick={() => applySaved(l)} />
            ))}
          </div>
        </div>
      )}
      {shownSaved.length > 0 && <p className="text-[13px] font-medium">Kinora looks</p>}
      <SectionChips value={section} onChange={setSection} onSurprise={() => setParams(pickLook(params, surpriseStyle(section)))} />
      <div className="-mx-1 flex gap-3 overflow-x-auto px-1 pb-1 pt-1">
        {sectionLooks.map(l => (
          <LookTile key={l.id} name={l.name} thumb={thumbs[l.id + bk]} swatch={swatches[l.id]} on={params.look === l.id} onClick={() => setParams(pickLook(params, l.id))} />
        ))}
        {custom && (
          <LookTile name={custom.title} thumb={thumbs[customKey]} swatch={swatchFor({ ...params, look: "custom" }, custom)} on={params.look === "custom"} onClick={() => setParams({ look: "custom" })} />
        )}
      </div>
      <p className="text-xs text-[var(--lab-muted)]">
        {params.look === "custom" ? custom?.title : (() => {
          const l = LOOKS.find(x => x.id === params.look);
          return <>{l?.season && <span className="mr-1 rounded-full bg-[var(--lab-raised)] px-2 py-0.5 text-[11px]" data-testid="look-season">{l.season.label} · {l.season.ja}</span>}{l?.note}</>;
        })()}
      </p>
      <Slider label="Look strength" min={0} max={1} value={params.lookStrength} defaultValue={1} onChange={v => setParams({ lookStrength: v })} percent />
      <Slider label="Boldness" min={0} max={2} value={params.boldness ?? 1} defaultValue={1.4} onChange={v => setParams({ boldness: v })} percent />
      {saving
        ? <SaveLookForm
            existing={[...new Set([...DEFAULT_CATEGORIES, ...saved.map(l => l.category)])]}
            defaultName={params.look === "custom" ? custom?.title ?? "My look" : `${LOOKS.find(l => l.id === params.look)?.name ?? "My"} variant`}
            onCancel={() => setSaving(false)}
            onSave={async (name, category) => {
              // Keep a picture of this photo in the look, so the look is recognisable on the Looks page
              let thumb: string | undefined;
              try { if (thumbSrc) thumb = renderThumb(thumbSrc, { ...params, grain: 0, halation: 0 }, custom); } catch { /* saved without a picture */ }
              const look: SavedLook = { id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, name, category, created: Date.now(), params: lookOnly(params), custom, thumb, origin: "develop" };
              await library.put(look);
              setSaved(s => [look, ...s]); setSaving(false); setMsg(`Saved ${name} to ${category}.`);
            }} />
        : <button type="button" onClick={() => setSaving(true)} className="flex items-center gap-2 text-sm text-[var(--lab-fg)] hover:text-[var(--lab-accent)]" data-testid="lab-save-look">
            <Bookmark className="h-4 w-4" /> Save this look to My looks
          </button>}
      <PasteRecipe onApply={(d, name) => { setCustom(null); setParams(recipePatch(params, d)); setMsg(`${name} applied from a recipe code.`); }} />
      <div className="mt-1 flex items-baseline justify-between gap-2">
        <p className="text-[13px] font-medium">Look Lab</p>
        <Link href="/studio" className="text-xs text-[var(--lab-muted)] underline hover:text-[var(--lab-fg)]" data-testid="lab-open-looklab">Open Look Lab</Link>
      </div>
      {analyzing
        ? <AnalyzeForm params={params} getSource={getSource} onCancel={() => setAnalyzing(false)}
            onApply={a => {
              setCustom(a.lut);
              setParams({ look: "custom", lookStrength: 1, grain: a.texture.grain, grainSize: a.texture.grainSize, vignette: a.texture.vignette, softness: a.texture.softness });
              setMsg(`${a.lut.title} applied. Save it to My looks to keep it, colour and texture together.`);
            }} />
        : <button type="button" onClick={() => setAnalyzing(true)} className="flex items-center gap-2 text-sm text-[var(--lab-fg)] hover:text-[var(--lab-accent)]" data-testid="lab-analyze">
            <ScanSearch className="h-4 w-4" /> Match a look from photos
          </button>}
      {learning
        ? <PairsForm unbake={params.unbake ?? 0} onCancel={() => setLearning(false)}
            onLearned={fit => { setCustom(fit.lut); setParams({ look: "custom", lookStrength: 1 }); setMsg(`${fit.lut.title}: average ΔE00 ${fit.deltaE.toFixed(1)} across ${fit.pairs.length} pairs. Save it to My looks to keep it.`); }} />
        : <button type="button" onClick={() => setLearning(true)} className="flex items-center gap-2 text-sm text-[var(--lab-fg)] hover:text-[var(--lab-accent)]" data-testid="lab-learn-pairs">
            <Layers className="h-4 w-4" /> Match from before/after shots
          </button>}
      <label className="flex cursor-pointer items-center gap-2 text-sm text-[var(--lab-fg)] hover:text-[var(--lab-accent)]" data-testid="lab-match">
        <ImageIcon className="h-4 w-4" /> Quick match to one image
        <input type="file" accept="image/*" className="sr-only" onChange={onReference} />
      </label>
      <p className="-mt-2 text-xs text-[var(--lab-muted)]">A quick colour nudge toward one still. For a full look (tone, colour, texture) from several references or a clip, use <Link href="/studio" className="underline">Look Lab</Link>.</p>
      <label className="flex cursor-pointer items-center gap-2 text-sm text-[var(--lab-muted)] hover:text-[var(--lab-fg)]">
        <Upload className="h-4 w-4" /> Import a .cube LUT
        <input type="file" accept=".cube" className="sr-only" onChange={onCube} />
      </label>
      {msg && <p className="text-xs text-[var(--lab-muted)]" role="status">{msg}</p>}
    </div>
  );
}

/**
 * Analyze a look from 1–10 finished photos that share it. Kinora measures every
 * pixel (tone, how each family of colours sits, split toning, grain, softness,
 * vignette) and rebuilds it as a LUT plus texture settings for this photo.
 */
function AnalyzeForm({ params, getSource, onApply, onCancel }: {
  params: LabParams; getSource: (edge?: number) => SourcePixels | null; onApply: (a: Analysis) => void; onCancel: () => void;
}) {
  const [files, setFiles] = useState<File[]>([]);
  const [name, setName] = useState("Analyzed look");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [profiles, setProfiles] = useState<{ src: LookProfile; ref: LookProfile } | null>(null);
  const [st, setSt] = useState<LookStrengths>(DEFAULT_STRENGTHS);
  const [result, setResult] = useState<Analysis | null>(null);

  const add = (list: FileList | null) => {
    if (!list) return;
    setFiles(f => [...f, ...Array.from(list)].slice(0, 10));
  };

  const analyze = async () => {
    setBusy(true); setErr(null);
    try {
      const source = getSource(ANALYSIS_EDGE);
      if (!source) throw new Error("Open a photo or video first, then analyze a look for it.");
      await new Promise(res => setTimeout(res, 30)); // let the busy state paint
      const refs: LookProfile[] = [];
      for (const f of files) refs.push(measure(await decodeTo(f, { edge: ANALYSIS_EDGE })));
      // The look's LUT sits on the Lab's neutral development, so measure the photo as that hands it over;
      // blending with a typical photo keeps the look sensible on your other shots too
      const base = { size: 33, title: "base", data: bakeLut({ ...DEFAULT_PARAMS, look: "neutral", unbake: params.unbake, sourceGain: params.sourceGain }, null, 33) };
      const src = blendProfiles(TYPICAL_SOURCE, measure(source, c => sampleCustom(base, c)), 0.5);
      setProfiles({ src, ref: combine(refs) });
    } catch (e) { setErr((e as Error).message || "Those images couldn't be read."); }
    finally { setBusy(false); }
  };

  // Rebuild and apply whenever the analysis or a strength changes
  useEffect(() => {
    if (!profiles) return;
    const id = setTimeout(() => {
      const a = buildLook(profiles.src, profiles.ref, name.trim() || "Analyzed look", st);
      setResult(a); onApply(a);
    }, 60);
    return () => clearTimeout(id);
  }, [profiles, st]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="grid gap-2 rounded-[10px] border border-[var(--lab-line)] p-3" data-testid="lab-analyzer">
      <p className="text-xs text-[var(--lab-muted)]">
        Add 1 to 10 photos that share the look you want: your own edits, stills from a film, shots from another app.
        Kinora reads every pixel (tone, colour, split toning, grain, softness, vignette) and rebuilds the look for this photo.
      </p>
      <div className="flex flex-wrap gap-1.5">
        {files.map((f, i) => (
          <span key={i} className="flex max-w-[11rem] items-center gap-1 rounded-[10px] border border-[var(--lab-line)] px-2 py-1 text-xs">
            <span className="truncate">{f.name}</span>
            <button type="button" aria-label={`Remove ${f.name}`} onClick={() => setFiles(fs => fs.filter((_, j) => j !== i))} className="text-[var(--lab-muted)] hover:text-[var(--lab-fg)]"><X className="h-3 w-3" /></button>
          </span>
        ))}
        {files.length < 10 && (
          <label className="flex cursor-pointer items-center gap-1 rounded-[10px] border border-dashed border-[var(--lab-line)] px-2 py-1 text-xs text-[var(--lab-muted)] hover:text-[var(--lab-fg)]">
            <Plus className="h-3.5 w-3.5" /> Add photos
            <input type="file" accept="image/*" multiple className="sr-only" data-testid="analyze-files" onChange={e => { add(e.target.files); e.target.value = ""; }} />
          </label>
        )}
      </div>
      <label className="grid gap-1 text-xs text-[var(--lab-muted)]">Name
        <input value={name} onChange={e => setName(e.target.value)} className="rounded-[10px] border border-[var(--lab-line)] bg-[var(--lab-bg)] px-2.5 py-1.5 text-sm text-[var(--lab-fg)]" />
      </label>
      {result && (
        <div className="grid gap-2 rounded-[10px] bg-[var(--lab-raised)] p-2" data-testid="analyze-report">
          <p className=" text-xs font-medium text-[var(--lab-muted)]">What Kinora found</p>
          <div className="flex flex-wrap gap-1">
            {result.traits.map(t => <span key={t} className="rounded-[10px] border border-[var(--lab-line)] px-1.5 py-0.5 text-xs">{t}</span>)}
          </div>
          <Slider label="Tone" min={0} max={1.5} value={st.tone} defaultValue={1} onChange={v => setSt(s => ({ ...s, tone: v }))} percent />
          <Slider label="Colour" min={0} max={1.5} value={st.color} defaultValue={1} onChange={v => setSt(s => ({ ...s, color: v }))} percent />
          <Slider label="Split tone" min={0} max={1.5} value={st.split} defaultValue={1} onChange={v => setSt(s => ({ ...s, split: v }))} percent />
          <Slider label="Texture" min={0} max={1.5} value={st.texture} defaultValue={1} onChange={v => setSt(s => ({ ...s, texture: v }))} percent />
          <p className="text-xs text-[var(--lab-muted)]">
            Texture sets grain {result.texture.grain.toFixed(2)}, softness {result.texture.softness.toFixed(2)} and vignette {result.texture.vignette.toFixed(2)} (fine-tune them in Texture).
          </p>
        </div>
      )}
      {err && <p className="text-xs text-red-600" role="alert">{err}</p>}
      <div className="flex gap-2">
        <button type="button" onClick={analyze} disabled={busy || files.length < 1} data-testid="analyze-run"
          className="min-h-[40px] rounded-full bg-[var(--lab-accent)] px-4 py-1.5 text-xs font-medium text-[var(--lab-accent-fg)] disabled:opacity-40">{busy ? "Analyzing…" : result ? "Analyze again" : "Analyze"}</button>
        <button type="button" onClick={onCancel} className="px-2 text-xs text-[var(--lab-muted)] hover:text-[var(--lab-fg)]">{result ? "Done" : "Cancel"}</button>
      </div>
    </div>
  );
}

/**
 * Learn a look from 2–12 before/after pairs of the same shots: the original
 * from the phone or camera, and the same frame as the look you want renders it.
 */
function PairsForm({ unbake, onLearned, onCancel }: { unbake: number; onLearned: (fit: PairFit) => void; onCancel: () => void }) {
  type Row = { id: number; before?: File; after?: File };
  const [rows, setRows] = useState<Row[]>([{ id: 1 }, { id: 2 }]);
  const [name, setName] = useState("Learned look");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [fit, setFit] = useState<PairFit | null>(null);
  const [align, setAlign] = useState(true);
  const ready = rows.filter(r => r.before && r.after);
  const set = (id: number, k: "before" | "after", f?: File) => setRows(rs => rs.map(r => (r.id === id ? { ...r, [k]: f } : r)));

  const learn = async () => {
    setBusy(true); setErr(null); setFit(null);
    try {
      const pairs = [];
      for (const [i, r] of ready.entries()) {
        const b = await decodeTo(r.before!, { edge: 320 });
        if (align) {
          // Shots taken a moment apart: line the after up with the before first
          const a = await decodeTo(r.after!, { edge: 480 });
          const al = alignPair(b, a);
          pairs.push({ name: `Pair ${i + 1}`, before: b.data, after: al.after, width: b.width, height: b.height, mask: al.mask });
        } else {
          const a = await decodeTo(r.after!, { width: b.width, height: b.height });
          pairs.push({ name: `Pair ${i + 1}`, before: b.data, after: a.data, width: b.width, height: b.height });
        }
      }
      await new Promise(res => setTimeout(res, 30)); // let the busy state paint
      // Custom LUTs sit on the Lab's neutral development, so learn from what that hands them
      const base = { size: 33, title: "base", data: bakeLut({ ...DEFAULT_PARAMS, look: "neutral", unbake }, null, 33) };
      // Robust fit: areas that changed between the shots (people, signs, reflections) are left out
      const result = fitPairsRobust(pairs, c => sampleCustom(base, c), name.trim() || "Learned look");
      setFit(result);
      onLearned(result);
    } catch (e) { setErr((e as Error).message || "Those images couldn't be read."); }
    finally { setBusy(false); }
  };

  return (
    <div className="grid gap-2 rounded-[10px] border border-[var(--lab-line)] p-3" data-testid="lab-pairs">
      <p className="text-xs text-[var(--lab-muted)]">
        Shoot the same scene twice: once plain (Before) and once with the look you want (After). Add 2 to 12 pairs across
        daylight, night and skin. Kinora learns one LUT that turns every Before into its After.
      </p>
      {rows.map((r, i) => (
        <div key={r.id} className="grid grid-cols-[auto_1fr_1fr_auto] items-center gap-1.5 text-xs">
          <span className="w-5 font-mono text-[var(--lab-muted)]">{i + 1}</span>
          {(["before", "after"] as const).map(k => (
            <label key={k} className={`cursor-pointer truncate rounded-[10px] border px-2 py-1.5 ${r[k] ? "border-[var(--lab-accent)]" : "border-dashed border-[var(--lab-line)] text-[var(--lab-muted)]"}`}>
              {r[k]?.name ?? (k === "before" ? "Before" : "After")}
              <input type="file" accept="image/*" className="sr-only" data-testid={`pair-${i}-${k}`} onChange={e => { set(r.id, k, e.target.files?.[0]); e.target.value = ""; }} />
            </label>
          ))}
          <button type="button" aria-label={`Remove pair ${i + 1}`} disabled={rows.length <= 2} onClick={() => setRows(rs => rs.filter(x => x.id !== r.id))}
            className="rounded-[10px] p-1 text-[var(--lab-muted)] hover:text-[var(--lab-fg)] disabled:opacity-30"><X className="h-3.5 w-3.5" /></button>
        </div>
      ))}
      <div className="flex items-center gap-3">
        <button type="button" disabled={rows.length >= 12} onClick={() => setRows(rs => [...rs, { id: Math.max(...rs.map(x => x.id)) + 1 }])}
          className="flex items-center gap-1 text-xs text-[var(--lab-fg)] hover:text-[var(--lab-accent)] disabled:opacity-40"><Plus className="h-3.5 w-3.5" /> Add pair</button>
        <span className="ml-auto font-mono text-xs text-[var(--lab-muted)]">{ready.length} of {rows.length} ready</span>
      </div>
      <label className="flex items-start gap-2 text-xs text-[var(--lab-fg)]">
        <input type="checkbox" checked={align} onChange={e => setAlign(e.target.checked)} className="mt-0.5" data-testid="pairs-align" />
        <span>Line up shots automatically<span className="block text-[var(--lab-muted)]">For pairs taken a moment apart or framed a little differently. Things that changed between the shots are left out.</span></span>
      </label>
      <label className="grid gap-1 text-xs text-[var(--lab-muted)]">Name
        <input value={name} onChange={e => setName(e.target.value)} className="rounded-[10px] border border-[var(--lab-line)] bg-[var(--lab-bg)] px-2.5 py-1.5 text-sm text-[var(--lab-fg)]" />
      </label>
      {fit && (
        <div className="grid gap-1 rounded-[10px] bg-[var(--lab-raised)] p-2 text-xs" data-testid="pairs-report">
          <div className="flex justify-between font-medium"><span>Fit, all pairs</span><span>ΔE00 {fit.deltaE.toFixed(1)}</span></div>
          {fit.pairs.map(p => (
            <div key={p.name} className="flex justify-between gap-2 text-[var(--lab-muted)]">
              <span>{p.name}{p.usable !== undefined && p.usable < 0.98 && <span> · {Math.round(p.usable * 100)}% of frame used</span>}{p.suspect && <span className="ml-1 text-amber-600"> · doesn't look like the same shot</span>}</span>
              <span className="font-mono">{p.startDeltaE.toFixed(1)} → {p.deltaE.toFixed(1)}</span>
            </div>
          ))}
          <p className="text-[var(--lab-muted)]">Under 3 is a close match; under 1.5 is hard to tell apart.</p>
        </div>
      )}
      {err && <p className="text-xs text-red-600" role="alert">{err}</p>}
      <div className="flex gap-2">
        <button type="button" onClick={learn} disabled={busy || ready.length < 2} data-testid="pairs-learn"
          className="min-h-[40px] rounded-full bg-[var(--lab-accent)] px-4 py-1.5 text-xs font-medium text-[var(--lab-accent-fg)] disabled:opacity-40">{busy ? "Learning…" : "Learn the look"}</button>
        <button type="button" onClick={onCancel} className="px-2 text-xs text-[var(--lab-muted)] hover:text-[var(--lab-fg)]">{fit ? "Done" : "Cancel"}</button>
      </div>
    </div>
  );
}

function SaveLookForm({ existing, defaultName, onSave, onCancel }: {
  existing: string[]; defaultName: string; onSave: (name: string, category: string) => void; onCancel: () => void;
}) {
  const [name, setName] = useState(defaultName);
  const [category, setCategory] = useState(existing[0]);
  const [newCat, setNewCat] = useState("");
  const finalCat = category === "__new" ? newCat.trim() : category;
  return (
    <form className="grid gap-2 rounded-[10px] border border-[var(--lab-line)] p-3" onSubmit={e => { e.preventDefault(); if (name.trim() && finalCat) onSave(name.trim(), finalCat); }}>
      <label className="grid gap-1 text-xs text-[var(--lab-muted)]" htmlFor="lab-save-name">Name
        <input id="lab-save-name" value={name} onChange={e => setName(e.target.value)} className="rounded-[10px] border border-[var(--lab-line)] bg-[var(--lab-bg)] px-2.5 py-1.5 text-sm text-[var(--lab-fg)]" />
      </label>
      <label className="grid gap-1 text-xs text-[var(--lab-muted)]" htmlFor="lab-save-cat">Category
        <select id="lab-save-cat" value={category} onChange={e => setCategory(e.target.value)} className="rounded-[10px] border border-[var(--lab-line)] bg-[var(--lab-bg)] px-2 py-1.5 text-sm text-[var(--lab-fg)]">
          {existing.map(c => <option key={c} value={c}>{c}</option>)}
          <option value="__new">New category…</option>
        </select>
      </label>
      {category === "__new" && (
        <input aria-label="New category name" placeholder="e.g. Wedding, Night city" value={newCat} onChange={e => setNewCat(e.target.value)}
          className="rounded-[10px] border border-[var(--lab-line)] bg-[var(--lab-bg)] px-2.5 py-1.5 text-sm text-[var(--lab-fg)]" />
      )}
      <div className="flex gap-2">
        <button type="submit" disabled={!name.trim() || !finalCat} className="min-h-[40px] rounded-full bg-[var(--lab-accent)] px-4 py-1.5 text-xs font-medium text-[var(--lab-accent-fg)] disabled:opacity-50">Save look</button>
        <button type="button" onClick={onCancel} className="rounded-[10px] border border-[var(--lab-line)] px-3 py-1.5 text-sm">Cancel</button>
      </div>
    </form>
  );
}

/** Every saved look, grouped by category, plus Kinora's own stocks as a pack. */
/** Develop → Looks → "Paste recipe code": a code (or a /r/ link) someone shared puts their look on this photo. */
function PasteRecipe({ onApply }: { onApply: (params: LabParams, name: string) => void }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const apply = (t = text) => {
    try {
      const d = decodeRecipe(t);
      onApply(d.params, LOOKS.find(l => l.id === d.look)?.name ?? "The look");
      setOpen(false); setText(""); setError(null);
    } catch (e) { setError(codeError(e)); }
  };
  const fromClipboard = async () => {
    try { const t = await navigator.clipboard.readText(); setText(t); if (t.trim()) apply(t); }
    catch { setError("Kinora can't read the clipboard here. Paste the code into the box instead."); }
  };
  if (!open) return (
    <button type="button" onClick={() => setOpen(true)} className="flex items-center gap-2 text-sm text-[var(--lab-fg)] hover:text-[var(--lab-accent)]" data-testid="lab-paste-recipe">
      <ClipboardPaste className="h-4 w-4" /> <Bi k="pasteRecipe" className="ml-1 text-xs text-[var(--lab-muted)]" />
    </button>
  );
  return (
    <form className="rc-paste" onSubmit={e => { e.preventDefault(); apply(); }} data-testid="lab-paste-form">
      <label htmlFor="lab-paste-code" className="text-[13px] font-medium"><Bi k="pasteRecipe" className="ml-2 text-xs font-normal text-[var(--lab-muted)]" /></label>
      <input id="lab-paste-code" value={text} onChange={e => { setText(e.target.value); setError(null); }} placeholder="K1…" autoComplete="off" autoCapitalize="off" spellCheck={false}
        aria-invalid={!!error} aria-describedby={error ? "lab-paste-error" : undefined} data-testid="lab-paste-input" />
      {error && <p id="lab-paste-error" className="rc-paste-error whitespace-pre-line" role="alert" data-testid="lab-paste-error">{error}</p>}
      <div className="flex flex-wrap gap-2">
        <button type="submit" disabled={!text.trim()} className="min-h-[44px] rounded-full bg-[var(--lab-accent)] px-4 text-sm font-medium text-[var(--lab-accent-fg)] disabled:opacity-40" data-testid="lab-paste-apply"><Bi k="apply" className="ml-1.5 text-xs opacity-70" /></button>
        {typeof navigator !== "undefined" && !!navigator.clipboard?.readText && (
          <button type="button" onClick={fromClipboard} className="min-h-[44px] rounded-full border border-[var(--lab-line)] px-4 text-sm"><Bi k="fromClipboard" className="ml-1.5 text-xs opacity-70" /></button>
        )}
        <button type="button" onClick={() => { setOpen(false); setError(null); }} className="min-h-[44px] rounded-full px-3 text-sm text-[var(--lab-muted)]"><Bi k="cancel" className="ml-1.5 text-xs opacity-70" /></button>
      </div>
      <p className="text-xs text-[var(--lab-muted)]">{STRINGS.pasteHint.en}<span lang="ja" className="block">{STRINGS.pasteHint.ja}</span></p>
    </form>
  );
}

/** A recipe code error in English and Japanese. */
function codeError(e: unknown): string {
  if (!(e instanceof RecipeCodeError)) return (e as Error)?.message || STRINGS.codeFormat.en;
  const k = ({ format: "codeFormat", checksum: "codeChecksum", version: "codeVersion", look: "codeLook" } as const)[e.reason];
  return `${STRINGS[k].en}\n${STRINGS[k].ja}`;
}

/** My looks moved to the Looks page (/looks); old links land there. */
function ToLooks({ newId }: { newId?: string | null }) {
  const [, navigate] = useLocation();
  useEffect(() => { navigate(newId ? `/looks?new=${encodeURIComponent(newId)}` : "/looks", { replace: true }); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}

function ExportSheet({ video, defaultName, onExport, onLogExport, onKinora, onRecipe, onClose, children, srcFull, crop }: {
  video: boolean; defaultName: string; children?: React.ReactNode;
  onRecipe: (name: string) => void;
  srcFull: { w: number; h: number }; crop: [number, number, number, number];
  onKinora: (name: string) => Promise<unknown> | void;
  onExport: (t: ExportTarget, name: string, onProgress?: (f: number) => void, opts?: ExportOpts) => Promise<string | FinishedDelivery | PreparedDelivery | void> | void;
  onLogExport: (spaceId: string, size: number, name: string, onProgress?: (f: number) => void, project?: ResolveProject) => Promise<string | void> | void;
  onClose: () => void;
}) {
  const [project, setProject] = useState<ResolveProject>(() => lastResolveProject());
  const [simpleSpace, setSimpleSpace] = useState(() => lastLogSpace().id);
  const [managedSpace, setManagedSpace] = useState("davinci-intermediate");
  const logSpace = project === "managed" ? managedSpace : simpleSpace;
  const setLogSpace = project === "managed" ? setManagedSpace : setSimpleSpace;
  const logSpaceObj = LOG_SPACES.find(x => x.id === logSpace) ?? LOG_SPACES[0];
  const [logSize, setLogSize] = useState(65);
  const [name, setName] = useState(defaultName);
  const [busy, setBusy] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [progress, setProgress] = useState(0);
  // The film-strip progress stays where the last export ran, and shows "done" for a moment after
  const lastBusy = useRef<string | null>(null);
  if (busy) lastBusy.current = busy;
  const done = useDonePulse(!!busy);
  const stripFor = (where: string) => {
    const b = busy ?? (done ? lastBusy.current : null);
    if (!b || b !== where) return null;
    const measured = b === "photo" || b === "video" || b === "resolve";
    const label = b === "resolve" ? "Baking the Resolve LUT" : b === "video" ? "Exporting the video" : b === "photo" ? "Exporting the photo" : "Exporting";
    return <FilmStripProgress value={measured && progress > 0 ? progress : null} label={label} done={!busy && done} />;
  };
  // What video export produces here: frame-accurate MP4/WebM via WebCodecs, or a real-time recording
  const [fmt, setFmt] = useState<{ ext: "mp4" | "webm"; frameAccurate: boolean } | null | undefined>(undefined);
  useEffect(() => { if (video) probeVideoExport().then(setFmt, () => setFmt(null)); }, [video]);
  const targets = EXPORT_TARGETS.filter(t => (video ? t.id !== "photo" : t.id !== "video"));
  const [photoChoice, setPhotoChoice] = useState<PhotoChoice>(() => loadPhotoChoice());
  const [videoChoice, setVideoChoice] = useState<VideoChoice | undefined>(undefined);
  const pInfo = FORMAT_INFO[photoChoice.format];
  const photoLabel = `Finished photo (${pInfo.label}${pInfo.deep ? ` ${photoChoice.depth}-bit` : ""})`;
  return (
    <Sheet title="Export" onClose={onClose}>
      <label className="mb-3 grid gap-1 text-xs text-[var(--lab-muted)]" htmlFor="lab-look-name">
        Look name
        <input id="lab-look-name" value={name} onChange={e => setName(e.target.value)} className="rounded-lg border border-[var(--lab-line)] bg-[var(--lab-raised)] px-3 py-2 text-sm text-[var(--lab-fg)]" />
      </label>
      {video ? <VideoQualitySection src={srcFull} onChange={setVideoChoice} /> : <PhotoFormatSection src={srcFull} crop={crop} onChange={setPhotoChoice} />}
      <div className="grid gap-1.5">
        {targets.map(t => (
          <Fragment key={t.id}>
          <button type="button" disabled={!!busy || (t.id === "video" && !fmt)}
            onClick={async () => {
              setBusy(t.id); setStatus(null); setProgress(0);
              const label = t.id === "photo" ? photoLabel : t.label;
              try {
                const note = await onExport(t, name, setProgress, { photo: photoChoice, video: videoChoice, deliverNow: true });
                if (isPreparedDelivery(note)) {
                  // Unreachable with deliverNow above; deliver rather than strand the render.
                  const d = await note.deliver();
                  setStatus(d.outcome === "cancelled" ? `${label} not saved — export cancelled.` : `${label} ready: ${deliveryStatusText(d.outcome, d.stats, { ios: isIOS() })}.`);
                } else if (note && typeof note === "object") {
                  // A finished photo reports its delivery outcome, not a blanket "ready"
                  setStatus(note.outcome === "cancelled" ? `${label} not saved — export cancelled.` : `${label} ready: ${deliveryStatusText(note.outcome, note.stats, { ios: isIOS() })}.`);
                } else setStatus(note ? `${label} ready: ${note}.` : `${label} ready.`);
              }
              catch (e) { setStatus((e as Error).message || "Export failed. Try again."); }
              finally { setBusy(null); }
            }}
            className="rounded-[10px] border border-[var(--lab-line)] px-3 py-2.5 text-left hover:border-[var(--lab-accent)] disabled:opacity-50">
            <div className="flex items-center justify-between text-sm font-medium">
              {t.id === "photo" ? photoLabel : t.label}<span className="text-xs text-[var(--lab-muted)]">{busy === t.id ? (t.id === "video" ? `${fmt?.frameAccurate ? "Rendering" : "Recording"} ${Math.round(progress * 100)}%` : t.id === "photo" ? `Rendering ${Math.round(progress * 100)}%` : "Working…") : (t.id === "video" && videoChoice?.tenBit ? "10-bit" : `.${t.id === "video" ? fmt?.ext ?? "mp4" : t.id === "photo" ? pInfo.ext : t.ext}`)}</span>
            </div>
            <div className="text-xs text-[var(--lab-muted)]">{t.apps}</div>
          </button>
          {stripFor(t.id)}
          </Fragment>
        ))}
        {[0].map(k => (
          <button key={"kinora" + k} type="button" disabled={!!busy} data-testid="lab-export-kinora"
            onClick={async () => { setStatus(null); try { await onKinora(name); setStatus("Kinora look file ready."); } catch (e) { setStatus((e as Error).message || "Export failed."); } }}
            className="rounded-[10px] border border-[var(--lab-line)] px-3 py-2.5 text-left hover:border-[var(--lab-accent)] disabled:opacity-50">
            <div className="flex items-center justify-between text-sm font-medium">Kinora look file<span className="text-xs text-[var(--lab-muted)]">.kinora</span></div>
            <div className="text-xs text-[var(--lab-muted)]">Every setting, colour and texture, as plain text: share it, keep it with a project, open it on another device</div>
          </button>
        ))}
        <button type="button" disabled={!!busy} data-testid="lab-export-recipe" onClick={() => onRecipe(name)}
          className="rounded-[10px] border border-[var(--lab-line)] px-3 py-2.5 text-left hover:border-[var(--lab-accent)] disabled:opacity-50">
          <div className="flex items-center justify-between text-sm font-medium">Recipe card<span className="text-xs text-[var(--lab-muted)]">.png</span></div>
          <div className="text-xs text-[var(--lab-muted)]">A picture of what's inside this edit, with a before and after: for Instagram posts and stories</div>
        </button>
      </div>
      {children}
      <div className="mt-3 grid gap-2 rounded-[10px] border border-[var(--lab-line)] p-3" data-testid="lab-resolve-export">
        <div className="text-sm font-medium">DaVinci Resolve (camera log)</div>
        <p className="text-xs text-[var(--lab-muted)]">This look as a LUT for log footage. Colour only; add grain and halation in Resolve. Which kind of project?</p>
        <div role="group" aria-label="Resolve project type" className="grid min-w-0 grid-cols-2 gap-1.5">
          {RESOLVE_PROJECTS.map(p => (
            <button key={p.id} type="button" aria-pressed={project === p.id} onClick={() => setProject(p.id)} data-testid={`lab-resolve-project-${p.id}`}
              className={`min-h-[44px] min-w-0 rounded-lg border px-2 text-xs ${project === p.id ? "border-[var(--lab-accent)] text-[var(--lab-fg)]" : "border-[var(--lab-line)] text-[var(--lab-muted)]"}`}>
              {p.label}
            </button>
          ))}
        </div>
        <p className="text-xs text-[var(--lab-muted)]" data-testid="lab-resolve-project-explain">{RESOLVE_PROJECTS.find(p => p.id === project)!.explain} Not sure? Project Settings &gt; Color Management &gt; Color science.</p>
        <label className="grid min-w-0 gap-1 text-xs text-[var(--lab-muted)]" htmlFor="lab-log-camera">
          Footage
          <select id="lab-log-camera" value={logSpace} onChange={e => setLogSpace(e.target.value)} data-testid="lab-log-camera"
            className="min-h-[44px] w-full min-w-0 rounded-lg border border-[var(--lab-line)] bg-[var(--lab-raised)] px-3 text-sm text-[var(--lab-fg)]">
            {LOG_SPACES.map(x => <option key={x.id} value={x.id}>{project === "managed" ? managedLabel(x) : x.name}</option>)}
          </select>
        </label>
        <p className="text-xs text-[var(--lab-muted)]">{project === "managed" ? managedHint(logSpaceObj) : logSpaceObj.hint}</p>
        <div className="flex items-center gap-2">
          {[33, 65].map(n => (
            <button key={n} type="button" aria-pressed={logSize === n} onClick={() => setLogSize(n)}
              className={`min-h-[44px] rounded-full border px-4 text-xs ${logSize === n ? "border-[var(--lab-accent)] text-[var(--lab-fg)]" : "border-[var(--lab-line)] text-[var(--lab-muted)]"}`}>
              {n === 65 ? "65-point (mastering)" : "33-point"}
            </button>
          ))}
          <button type="button" disabled={!!busy} data-testid="lab-resolve-export-go"
            onClick={async () => {
              setBusy("resolve"); setStatus(null); setProgress(0);
              try { await onLogExport(logSpace, logSize, name, setProgress, project); setStatus(project === "managed" ? "Resolve Color Managed LUT ready." : "Resolve LUT ready."); }
              catch (e) { setStatus((e as Error).message || "Export failed. Try again."); }
              finally { setBusy(null); }
            }}
            className="ml-auto min-h-[44px] rounded-full bg-[var(--lab-accent)] px-4 text-sm font-medium text-[var(--lab-accent-fg)] disabled:opacity-50">
            {busy === "resolve" ? `Baking ${Math.round(progress * 100)}%` : "Export .cube"}
          </button>
        </div>
        {stripFor("resolve")}
        <p className="text-xs text-[var(--lab-muted)]">{project === "managed"
          ? "Color Managed: timeline DaVinci WG/Intermediate, output Rec.709 Gamma 2.4, Input and Output DRT (tone mapping) None. Don't use a Simple-project LUT here: it would be converted twice."
          : "For log footage in DaVinci Resolve: DaVinci YRGB, Rec.709 Gamma 2.4 timeline; balance before the LUT."}</p>
      </div>
      <p className="mt-3 text-xs text-[var(--lab-muted)]">
        The LUTs above expect Rec.709 / sRGB footage; for log footage use the Resolve export. For Lightroom and Camera Raw, use the Lightroom profile (.xmp): it carries the same look.
      </p>
      {video && fmt !== undefined && <p className="mt-2 text-xs text-[var(--lab-muted)]">{
        fmt?.frameAccurate
          ? `Every frame is graded and re-encoded at the clip's own frame rate, with sound, as ${fmt.ext === "mp4" ? "an H.264 MP4" : "a VP9 WebM"}. Keep this tab open until it finishes.`
          : fmt
            ? "This browser records the clip through the look in real time, so a 30-second clip takes about 30 seconds and slow devices can drop frames. Keep this tab open."
            : "This browser can't export video; try Chrome, Edge or Safari 17+."
      }</p>}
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
    tv: "rounded-[10px] border-[8px] border-[#080808] shadow-[0_10px_30px_rgba(0,0,0,.6)]",
    paper: "border-[14px] border-[#f2efe8] shadow-[0_6px_24px_rgba(0,0,0,.5)]",
  };
  return <div className={`overflow-hidden ${styles[frame]}`} style={{ width: w, height: h, boxSizing: "content-box" }}>{children}</div>;
}



function PillButton({ onClick, children }: { onClick: () => void; children: React.ReactNode }) {
  return <button type="button" onClick={onClick} className="min-h-[44px] rounded-full border border-[var(--lab-line)] bg-[var(--lab-panel)] px-5 text-sm transition-colors duration-150 hover:border-[var(--lab-muted)]">{children}</button>;
}

function IconButton({ label, onClick, disabled, children, testId, glass }: { label: string; onClick: () => void; disabled?: boolean; children: React.ReactNode; testId?: string; glass?: boolean }) {
  return (
    <button type="button" aria-label={label} title={label} onClick={onClick} disabled={disabled} data-testid={testId}
      className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full transition-colors duration-150 disabled:opacity-35 ${glass ? "hover:bg-white/10" : "border border-[var(--lab-line)] bg-[var(--lab-panel)] hover:border-[var(--lab-muted)]"}`}>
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
        className="animate-rise max-h-[85dvh] w-full overflow-y-auto rounded-t-[16px] border-t border-[var(--lab-line)] bg-[var(--lab-panel)] px-[max(16px,env(safe-area-inset-left))] pb-[max(16px,env(safe-area-inset-bottom))] pt-3 sm:max-w-md sm:rounded-[16px] sm:border">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-sm font-medium">{title}</h2>
          <button type="button" onClick={onClose} aria-label="Close" className="-mr-2 flex h-11 w-11 items-center justify-center rounded-full hover:bg-[var(--lab-raised)]"><X className="h-4 w-4" /></button>
        </div>
        {children}
      </div>
    </div>
  );
}




/** RGB histogram of the preview, in the corner of the photo (Light, Color and Grade tabs). */
function HistoBadge({ h }: { h: Histogram }) {
  const W = 120, H = 44;
  const lo = h.clipLo > 0.004, hi = h.clipHi > 0.004;
  return (
    <div className="dk-histo" role="img" aria-label={`Histogram${lo ? ", shadows clipping" : ""}${hi ? ", highlights clipping" : ""}`} data-testid="lab-histogram">
      <svg viewBox={`0 0 ${W} ${H}`} width={W} height={H} aria-hidden="true">
        <path d={histPath(h.r, W, H)} fill="#FF5A4E" />
        <path d={histPath(h.g, W, H)} fill="#5ED16A" />
        <path d={histPath(h.b, W, H)} fill="#5B8DF0" />
      </svg>
      {lo && <i className="is-lo" title="Shadows clipping" />}
      {hi && <i className="is-hi" title="Highlights clipping" />}
    </div>
  );
}
