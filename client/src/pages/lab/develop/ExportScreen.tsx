import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "wouter";
import { ChevronLeft, Lock, Check, Share2 } from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { TIER_CONFIG, canUseGridSize, normalizeTier, type ExportGate } from "@shared/tiers";
import { ExportPaywall } from "@/components/shop/ExportPaywall";
import { isGate, lutsUsed } from "@/lib/exportGate";
import { EDITOR_TARGETS } from "@shared/resolve-workflows";
import { cropRect, type CustomLut, type LabParams } from "@/lib/lab/pipeline";
import { exportSize, isIOS, loadPhotoChoice, oversizeWarning, savePhotoChoice, type PhotoChoice, type SizeId } from "@/lib/lab/photoexport";
import { createPhotoExportSession, deliveryReadyText, deliveryStatusText, deliveryVerified, isPreparedDelivery, type FinishedDelivery, type PreparedDelivery } from "@/lib/lab/deliver";
import { isNativeApp } from "@/lib/native/platform";
import { LOG_SPACES, lastLogSpace, type ResolveProject } from "@/lib/lab/logexport";
import { type SourcePixels } from "./thumbs";
import { TARGETS, jobFor, lutBytes, type LutFormat, type Target } from "./exportTargets";
import { defaultExportTarget } from "@/lib/firstrun";
import { haptic } from "@/lib/motion";
export { TARGETS, jobFor, lutBytes };

/**
 * Develop › Export (docs/design/prototype: Export). A target knob picks where the
 * look is going; the LCD says what file you'll get; the button writes it with
 * Kinora's engine. Every LUT is baked from the look on this device.
 */
const ANG = (i: number) => -135 + i * 45;

export function ExportScreen({
  lookName, code, strength, video, fullSize, params, custom, thumbSrc,
  onLut, onLog, onFinished, onMore, onClose, onShareCard,
}: {
  lookName: string;
  code: string;
  strength: number;
  video: boolean;
  fullSize: { w: number; h: number };
  params: LabParams;
  custom: CustomLut | null;
  thumbSrc: SourcePixels | null;
  onLut: (size: number, format: LutFormat) => Promise<string | void> | void;
  onLog: (spaceId: string, size: number, onProgress: (f: number) => void, project: ResolveProject) => Promise<string | void> | void;
  onFinished: (onProgress: (f: number) => void, o?: { fit?: boolean }) => Promise<string | FinishedDelivery | PreparedDelivery | void> | void;
  onMore: () => void;
  onClose: () => void;
  /** Open the look card (before/after with a link that opens this look) to share. */
  onShareCard?: () => void;
}) {
  const { user } = useAuth();
  const tier = normalizeTier(user?.tier);
  // Opens on saving the edit itself (the photo or video); the LUT for the person's editor is one tap away
  const PHOTO = TARGETS.findIndex(x => x.id === "photo");
  const lutDefault = defaultExportTarget();
  const [t, setT] = useState(PHOTO);
  const [foot, setFoot] = useState<"normal" | "log">("normal");
  const [grid, setGrid] = useState(33);
  const [format, setFormat] = useState<"cube" | "3dl">("cube");
  const [logSpace, setLogSpace] = useState(() => {
    const s = lastLogSpace().id;
    return s === "rec709-camera" || s === "davinci-intermediate" ? "bmd-film-gen5" : s;
  });
  const [busy, setBusy] = useState(false);
  const [gate, setGate] = useState<ExportGate | null>(null);
  const plan = TIER_CONFIG[tier];
  const [used, setUsed] = useState(() => lutsUsed());
  useEffect(() => { const on = () => setUsed(lutsUsed()); window.addEventListener("kinora:lut-quota", on); return () => window.removeEventListener("kinora:lut-quota", on); }, []);
  const [progress, setProgress] = useState(0);
  // verified: the file's arrival is confirmed (a native save or a completed
  // share) — only then may the button claim "✓ Exported".
  const [status, setStatus] = useState<{ ok: boolean; verified?: boolean; text: string } | null>(null);
  // Two-step photo delivery: on the web a finished render is held here until
  // the Save / Share button's own tap delivers it (iOS only honours
  // navigator.share() inside a tap's activation window, which the render has
  // already spent). In the app, onFinished delivers immediately and this
  // session stays empty.
  const [session] = useState(() => createPhotoExportSession());
  const [, setSessionTick] = useState(0);
  const syncSession = () => setSessionTick(n => n + 1);
  const heldRender = session.state === "ready" || session.state === "delivering" ? session.prepared : null;
  const delivering = session.state === "delivering";
  const dropHeldRender = () => { if (session.state !== "empty") { session.clear(); syncSession(); } };
  const [shake, setShake] = useState(0);
  const [flash, setFlash] = useState(0);
  const target = TARGETS[t];
  const finished = target.id === "photo";
  // Finished photos: size and format, shared with the More options sheet (same saved choice)
  const [photo, setPhoto] = useState<PhotoChoice>(() => loadPhotoChoice());
  const setPhotoChoice = (p: Partial<PhotoChoice>) => { dropHeldRender(); setPhoto(c => { const n = { ...c, ...p }; savePhotoChoice(n); return n; }); };
  const outPx = fullSize.w ? exportSize(fullSize.w, fullSize.h, cropRect(params, fullSize.w, fullSize.h), photo.size) : null;
  const photoWarning = !video && outPx ? oversizeWarning(photo, outPx.width, outPx.height) : null;
  const can65 = canUseGridSize(tier, 65);
  const lutFormat: LutFormat = target.id === "lightroom" ? "xmp" : target.log === true || (target.id === "resolve" && foot === "log") ? "cube" : format;
  const job = jobFor(target.id, foot, grid, lutFormat, logSpace);

  // Backdrop: this photo in this look, blurred (the engine render, not a stock image)

  const pick = (i: number) => {
    const k = Math.max(0, Math.min(TARGETS.length - 1, i));
    if (k === t) return;
    const nt = TARGETS[k];
    setT(k); setStatus(null); setFlash(f => f + 1); dropHeldRender();
    if (nt.log === true) setFoot("log"); else if (nt.log === false) setFoot("normal");
    haptic(5);
  };

  const pickGrid = (n: number) => {
    if (n === 65 && !can65) { setShake(s => s + 1); haptic([10, 40, 10]); return; }
    setGrid(n);
  };

  // free: export within the free tier (the pay-at-export sheet's second button)
  const run = async (free = false) => {
    setBusy(true); setStatus(null); setProgress(0); setGate(null); dropHeldRender();
    try {
      let note: string | FinishedDelivery | PreparedDelivery | void;
      if (job.kind === "finished") note = await onFinished(setProgress, { fit: free });
      else if (job.kind === "lut") note = free ? await onLut(job.format === "xmp" ? 32 : 33, job.format === "xmp" ? "xmp" : "cube") : await onLut(job.size, job.format);
      else note = await onLog(job.spaceId, job.size, setProgress, job.project);
      if (isPreparedDelivery(note)) {
        // Web photo flow: the render is done and held — no share, no download
        // has been attempted. The primary button becomes Save / Share, whose
        // own tap delivers with fresh user activation.
        session.attach(note); syncSession();
        setStatus({ ok: true, text: deliveryReadyText(note.stats) });
      } else if (note && typeof note === "object") {
        // A finished photo reports how it actually left the device; the verb
        // (and the ✓) follow the verified outcome, never a blanket "Saved".
        const ok = note.outcome !== "cancelled";
        setStatus({ ok, verified: deliveryVerified(note.outcome), text: deliveryStatusText(note.outcome, note.stats, { ios: isIOS() }) });
        if (ok) haptic([8, 50, 14]);
      } else {
        setStatus({ ok: true, verified: true, text: note ? `Saved: ${note}` : "Saved to your device." });
        haptic([8, 50, 14]);
      }
    } catch (e) {
      if (isGate(e)) { setGate(e.gate); haptic("select"); }
      else setStatus({ ok: false, text: (e as Error).message || "Export failed. Try again." });
    } finally { setBusy(false); }
  };

  // The Save / Share tap: deliver the held render now, inside this tap's
  // activation window. A cancelled sheet returns the session to "ready", so
  // the same button can be tapped again — the render is never stranded.
  const deliverHeld = async () => {
    const attempt = session.deliver();
    syncSession();
    try {
      const d = await attempt;
      setStatus({ ok: d.outcome !== "cancelled", verified: deliveryVerified(d.outcome), text: deliveryStatusText(d.outcome, d.stats, { ios: isIOS() }) });
      if (d.outcome !== "cancelled") haptic([8, 50, 14]);
    } catch (e) {
      setStatus({ ok: false, text: (e as Error).message || "Export failed. Try again." });
    } finally { syncSession(); }
  };

  // LCD readout
  const csText = finished ? (video ? "MP4 · REC.709" : "PHOTO · SRGB")
    : `.${lutFormat.toUpperCase()} · ${target.id === "resolve" ? (foot === "log" ? "CAMERA LOG" : "REC.709") : target.cs}`;
  const size = job.kind === "finished" ? null : lutBytes(job.size, job.kind === "lut" ? job.format : "cube");
  const sizeN = size == null ? (outPx && !video ? `${((outPx.width * outPx.height) / 1e6).toFixed(1)}` : fullSize.w ? `${((fullSize.w * fullSize.h) / 1e6).toFixed(1)}` : "—") : size < 1e6 ? String(Math.round(size / 1000)) : (size / 1e6).toFixed(1);
  const sizeU = size == null ? "MP" : size < 1e6 ? "KB" : "MB";
  const gridText = finished ? (outPx && !video ? `${outPx.width} × ${outPx.height} · ${photo.format === "jpeg" ? "JPEG" : photo.format.toUpperCase()}` : "FULL SIZE · GRAIN + HALATION")
    : `${({ 17: "SMALL GRID", 32: "PROFILE GRID", 33: "STANDARD GRID", 65: "FINE GRID" } as Record<number, string>)[job.kind === "lut" || job.kind === "log" ? job.size : 33]} · ${job.kind === "finished" ? "" : job.size}³`;
  const buttonText = busy
    ? (job.kind === "lut" ? "Writing…" : `${finished ? (video ? "Rendering" : "Rendering") : "Baking"} ${Math.round(progress * 100)}%`)
    : finished ? (video ? "Save video" : "Save photo") : lutFormat === "xmp" ? "Export profile" : `Export .${lutFormat}`;

  const hint = (() => {
    if (foot === "log" && (target.id === "capcut" || target.id === "photo")) return <><b>Log footage in CapCut?</b> Convert it to Rec.709 first (for DJI, with DJI's own LUT), then add the Kinora LUT.</>;
    if (target.id === "dlogm") return <>DJI doesn't publish the maths for D-Log M, so <b>Kinora works after DJI's own conversion</b>: DJI's D-Log M to Rec.709 LUT on the first node, Kinora's after it.</>;
    if (target.id === "dwg") return <>One <b>Color managed</b> LUT fits every camera on a DaVinci WG/Intermediate timeline. Don't use it in a Simple project.</>;
    if (target.id === "lightroom") return <>A <b>Lightroom profile</b> with this exact look inside. Works in Lightroom Classic, Lightroom on desktop and phone, and Camera Raw, with an Amount slider from 0 to 200.</>;
    if (target.id === "applelog") return <>For iPhone 15 Pro and later recording in <b>Apple Log</b>: the LUT turns the log footage into the finished look.</>;
    return null;
  })();

  return (
    <div className="dk-ex" role="dialog" aria-modal="true" aria-label="Export" data-testid="export-screen">
      <div className="dk-ex-sc">
        <header className="dk-ex-head">
          <button type="button" className="dk-ex-back" onClick={onClose} data-testid="export-back"><ChevronLeft /> Develop</button>
          <h1>Export<span>{finished ? (video ? "Finished video" : "Finished photo") : "LUT for your editor"}</span></h1>
          <span aria-hidden="true" />
        </header>

        <div>
          {finished && <p className="dk-eb">Your edit, with texture</p>}
          <h2 className="dk-ex-h1">{lookName}</h2>
          <p className="dk-ex-lede">{code} · strength {strength}</p>
        </div>

        <div key={flash} className={`dk-lcdp${flash ? " dk-flash-panel" : ""}`} aria-live="polite" data-testid="export-lcd">
          <div className="dk-lr"><span>READY FOR {target.name.toUpperCase()}</span><span style={{ textAlign: "right" }}>{csText}</span></div>
          <div className="dk-lr" style={{ alignItems: "flex-end" }}>
            <span><span className="dk-big">{sizeN}</span> <i>{sizeU}</i></span>
            <span style={{ textAlign: "right" }}>{gridText}</span>
          </div>
        </div>

        <div>
          <p className="dk-flabel">Target</p>
          <Knob index={t} onPick={pick} />
        </div>

        {!finished && <>
          <div className="dk-exrow">
            <p className="dk-flabel">Footage</p>
            <Seg name="Footage" value={foot} onChange={v => { setFoot(v as "normal" | "log"); if (v === "normal" && target.log === true) pick(1); setStatus(null); }}
              options={[["normal", "Normal video"], ["log", "Camera log"]]} />
            {target.id === "resolve" && foot === "log" && (
              <label className="dk-exselect">
                <span className="dk-flabel">Camera</span>
                <select value={logSpace} onChange={e => setLogSpace(e.target.value)} data-testid="export-camera">
                  {LOG_SPACES.filter(s => s.id !== "rec709-camera" && s.id !== "davinci-intermediate").map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
                </select>
              </label>
            )}
            {hint && <p className="dk-hint">{hint}</p>}
          </div>
          <div className="dk-exrow">
            <p className="dk-flabel">Grid size</p>
            <Seg key={shake} name="Grid size" value={lutFormat === "3dl" ? "17" : lutFormat === "xmp" ? "33" : String(grid)} shake={shake > 0}
              onChange={v => pickGrid(Number(v))} disabled={lutFormat === "3dl" || lutFormat === "xmp"}
              options={[["17", "17"], ["33", "33"], ["65", <>{!can65 && <Lock aria-hidden />}65{!can65 && <span className="dk-pro">Pro</span>}</>]]} />
            {shake > 0 && !can65 && <p className="dk-fine">65-point LUTs are in Pro. <Link href="/upgrade" className="underline">See plans</Link></p>}
            {lutFormat === "3dl" && <p className="dk-fine">.3dl files are always 17-point.</p>}
            {lutFormat === "xmp" && <p className="dk-fine">Lightroom profiles are 32-point, the most Camera Raw accepts.</p>}
            {plan.monthlyLuts >= 0 && <p className="dk-fine" data-testid="export-lut-quota">{Math.max(0, plan.monthlyLuts - used)} of {plan.monthlyLuts} free LUTs left this month.</p>}
          </div>
          {(target.id === "capcut" || (target.id === "resolve" && foot === "normal")) && (
            <div className="dk-exrow">
              <p className="dk-flabel">Format</p>
              <Seg name="Format" value={format} onChange={v => setFormat(v as "cube" | "3dl")} options={[["cube", ".cube"], ["3dl", ".3dl"]]} />
            </div>
          )}
        </>}

        {finished && !video && <>
          <div className="dk-exrow">
            <p className="dk-flabel">Size</p>
            <Seg name="Size" value={["original", "long4096", "long2048", "long1080"].includes(photo.size) ? photo.size : "original"} onChange={v => setPhotoChoice({ size: v as SizeId })}
              options={[["original", <>Full{plan.maxExportLongEdge > 0 && <span className="dk-pro">Plus</span>}</>], ["long4096", <>4096{plan.maxExportLongEdge > 0 && plan.maxExportLongEdge < 4096 && <span className="dk-pro">Plus</span>}</>], ["long2048", "2048"], ["long1080", "1080"]]} />
            <p className="dk-fine">Long edge in pixels. 2048 suits Instagram; 1080 suits messages and stories.</p>
          </div>
          <div className="dk-exrow">
            <p className="dk-flabel">Format</p>
            <Seg name="Photo format" value={["jpeg", "png", "tiff"].includes(photo.format) ? photo.format : "jpeg"} onChange={v => setPhotoChoice({ format: v as PhotoChoice["format"] })}
              options={[["jpeg", "JPEG"], ["png", "PNG"], ["tiff", "TIFF"]]} />
          </div>
          {photoWarning && <p className="dk-fine">{photoWarning}</p>}
        </>}

        <button type="button" className={`dk-btn-amber dk-ex-go${busy || delivering ? " is-busy" : ""}`} onClick={heldRender ? deliverHeld : () => run()} disabled={busy || delivering} data-testid="export-go"
          style={{ "--p": `${Math.round(progress * 100)}%` } as React.CSSProperties}>
          {heldRender
            ? (delivering ? "Opening…" : "Save / Share photo")
            : status?.ok && status.verified && !busy ? <><Check aria-hidden /> Exported</> : buttonText}
        </button>
        {status && <p className={`dk-ex-status${status.ok ? "" : " is-err"}`} role="status">{status.text}</p>}
        {finished && !busy && (
          <button type="button" className="dk-btn-ghost dk-ex-share" onClick={() => pick(lutDefault)} data-testid="export-to-lut">
            Use this look in {TARGETS[lutDefault].app} (LUT)
          </button>
        )}
        {status?.ok && !busy && onShareCard && (
          <button type="button" className="dk-btn-ghost dk-ex-share" onClick={onShareCard} data-testid="export-share-card">
            <Share2 aria-hidden /> Share your look card
          </button>
        )}
        <ExportPaywall gate={gate} onClose={() => setGate(null)} onFree={gate?.free ? () => run(true) : undefined}
          preview={{ src: thumbSrc, params, custom }} />

        <Guide target={target} />

        <button type="button" className="dk-ex-more" onClick={onMore} data-testid="export-more">
          More export options: file name, photo format and size, video quality, .3dl and HALD, .kinora file, before/after, recipe card
        </button>
        <p className="dk-fine" style={{ textAlign: "center" }}>
          {finished
            ? isNativeApp()
              ? "Full resolution with grain, halation and every texture setting. Nothing uploads: it saves to your device."
              : "Full resolution with grain, halation and every texture setting. Nothing uploads: Save opens the share sheet — tap Save Image to put it in Photos — or the file downloads instead."
            : "A LUT carries colour only. Grain, halation and other texture stay in Kinora, or go on top in your editor."}
        </p>
      </div>
    </div>
  );
}

/** The target dial: seven detents on a 270° arc; drag, tap a label, scroll, or use the arrow keys. */
function Knob({ index, onPick }: { index: number; onPick: (i: number) => void }) {
  const knob = useRef<HTMLDivElement>(null);
  const [live, setLive] = useState<number | null>(null);
  const [settle, setSettle] = useState(false);
  const drag = useRef<{ id: number; last: number } | null>(null);
  const wheelLock = useRef(false);
  const angAt = (e: React.PointerEvent) => {
    const r = knob.current!.getBoundingClientRect();
    return (Math.atan2(e.clientX - (r.left + r.width / 2), (r.top + r.height / 2) - e.clientY) * 180) / Math.PI;
  };
  const ticks = useMemo(() => {
    const out: { x1: number; y1: number; x2: number; y2: number; mj: boolean }[] = [];
    for (let d = -150; d <= 150; d += 7.5) {
      const mj = d >= -135 && d <= 135 && Math.abs(((d + 135) % 45 + 45) % 45) < 0.01;
      const a = (d * Math.PI) / 180, r1 = mj ? 70 : 74, r2 = 82;
      out.push({ x1: 100 + Math.sin(a) * r1, y1: 100 - Math.cos(a) * r1, x2: 100 + Math.sin(a) * r2, y2: 100 - Math.cos(a) * r2, mj });
    }
    return out;
  }, []);
  useEffect(() => { setSettle(true); const t = setTimeout(() => setSettle(false), 460); return () => clearTimeout(t); }, [index]);
  return (
    <div className="dk-knobw" role="radiogroup" aria-label="Target"
      onWheel={e => {
        const d = e.deltaY || e.deltaX; if (Math.abs(d) < 4 || wheelLock.current) return;
        wheelLock.current = true; onPick(index + (d > 0 ? 1 : -1)); setTimeout(() => { wheelLock.current = false; }, 160);
      }}>
      {TARGETS.map((tg, i) => {
        const a = (ANG(i) * Math.PI) / 180, r = 118;
        return (
          <button key={tg.id} type="button" role="radio" aria-checked={i === index} className="dk-kl" data-testid={`target-${tg.id}`}
            style={{ left: `${50 + (Math.sin(a) * r) / 3.61}%`, top: 136 - Math.cos(a) * r }} onClick={() => onPick(i)}>
            <b>{tg.name}</b><small>{tg.sub}</small>
          </button>
        );
      })}
      <svg className="dk-knobsvg" viewBox="0 0 200 200" aria-hidden="true">
        {ticks.map((k, i) => <line key={i} x1={k.x1} y1={k.y1} x2={k.x2} y2={k.y2} stroke="currentColor" strokeWidth={k.mj ? 1.6 : 0.8} opacity={k.mj ? 0.9 : 0.45} />)}
      </svg>
      <div ref={knob} className="dk-knob" role="slider" tabIndex={0} aria-label="Target dial" aria-valuemin={0} aria-valuemax={TARGETS.length - 1}
        aria-valuenow={index} aria-valuetext={`${TARGETS[index].name}, ${TARGETS[index].sub}`}
        onPointerDown={e => { if (e.button > 0) return; drag.current = { id: e.pointerId, last: index }; try { knob.current?.setPointerCapture(e.pointerId); } catch { /* old browsers */ } e.preventDefault(); }}
        onPointerMove={e => {
          const d = drag.current; if (!d || d.id !== e.pointerId) return;
          const a = Math.max(-140, Math.min(140, angAt(e)));
          setLive(a);
          const i = Math.max(0, Math.min(TARGETS.length - 1, Math.round((a + 135) / 45)));
          if (i !== d.last) { d.last = i; onPick(i); }
        }}
        onPointerUp={() => { drag.current = null; setLive(null); }}
        onPointerCancel={() => { drag.current = null; setLive(null); }}
        onKeyDown={e => {
          if (e.key === "ArrowRight" || e.key === "ArrowUp") { e.preventDefault(); onPick(index + 1); }
          else if (e.key === "ArrowLeft" || e.key === "ArrowDown") { e.preventDefault(); onPick(index - 1); }
          else if (e.key === "Home") { e.preventDefault(); onPick(0); }
          else if (e.key === "End") { e.preventDefault(); onPick(TARGETS.length - 1); }
        }}>
        <div className={`dk-knobr${settle && live === null ? " is-settle" : ""}`} style={{ "--ang": `${live ?? ANG(index)}deg` } as React.CSSProperties} />
      </div>
    </div>
  );
}

function Seg({ name, value, options, onChange, disabled, shake }: {
  name: string; value: string; options: [string, React.ReactNode][]; onChange: (v: string) => void; disabled?: boolean; shake?: boolean;
}) {
  const i = Math.max(0, options.findIndex(o => o[0] === value));
  return (
    <div className={`dk-seg${disabled ? " is-dim" : ""}${shake ? " is-shake" : ""}`} role="radiogroup" aria-label={name}
      style={{ "--n": options.length, "--i": i } as React.CSSProperties}>
      <span className="dk-seg-i" aria-hidden="true" />
      {options.map(([v, label]) => (
        <button key={v} type="button" role="radio" aria-checked={v === value} onClick={() => onChange(v)} disabled={disabled}>{label}</button>
      ))}
    </div>
  );
}

/** How to install the file in the target's editor, without leaving Develop. */
function Guide({ target }: { target: Target }) {
  const editor = EDITOR_TARGETS.find(e => e.id === target.guide);
  const steps: string[] =
    target.guide === "dji" ? [
      "In Resolve, use a Simple project (DaVinci YRGB, Rec.709 Gamma 2.4 timeline).",
      "Node 01: DJI's own D-Log M to Rec.709 LUT (from DJI's site).",
      "Node 02: this Kinora LUT. Balance before it, texture after.",
    ] : target.guide === "dwg" ? [
      "Project Settings › Color Management: DaVinci YRGB Color Managed, processing mode Custom.",
      "Timeline DaVinci WG/Intermediate, output Rec.709 Gamma 2.4, Input and Output DRT None.",
      "Set each clip's Input Color Space to its camera; one Kinora Color managed LUT fits every clip.",
    ] : target.guide === "lightroom" ? [
      "Lightroom Classic: Develop › Profile Browser (the four squares by Profile) › + › Import Profiles, then pick the .xmp.",
      "Lightroom on desktop: Edit › Profile › Browse › ⋯ › Import Profiles. It syncs to Lightroom on your phone.",
      "Lightroom on a phone: open a photo › Presets › ⋯ › Import Presets & Profiles (or let it sync from desktop).",
      "Camera Raw / Photoshop: drop the .xmp into Camera Raw's Settings folder, or use Import Profiles in its Profile Browser.",
      "Find it under Profiles › Kinora. The Amount slider runs 0-200%.",
    ] : target.guide === "photo" ? [
      isNativeApp()
        ? "It saves to your device: Photos on iPhone, Downloads on a computer."
        : "It leaves through the share sheet or a download: tap Save Image in the sheet to put it in Photos. A download lands in Files › Downloads on iPhone, or Downloads on a computer — a browser can't save straight to Photos.",
      "Exported photos keep grain, halation and every texture setting.",
    ] : editor ? editor.applySteps : [];
  const where = target.guide === "photo" || target.guide === "lightroom" ? null : editor?.lutFolder;
  return (
    <details className="dk-guide" data-testid="export-guide">
      <summary>How to install in {target.app} ›</summary>
      {where && <p className="dk-fine">LUT folder: {where}</p>}
      <ol>{steps.map((s, i) => <li key={i}>{s}</li>)}</ol>
      <p className="dk-fine">
        More: <Link href="/resources/install-luts" className="underline">Install LUTs</Link>
        {target.guide === "dji" && <> · <a href="/help#dji-dlogm" className="underline">DJI D-Log M</a></>}
        {target.id === "applelog" && <> · <a href="/help#apple-log" className="underline">Apple Log</a></>}
        {" "}· <Link href="/guides" className="underline">Editor guides</Link>
      </p>
    </details>
  );
}
