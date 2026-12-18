/**
 * Before/after in Develop: the draggable split over the preview, the Before/After
 * badge, and the export panel (animated video from a clip or a photo, or a still).
 */
import { useEffect, useRef, useState } from "react";
import {
  BA_DEFAULTS, BA_FORMATS, BA_MODES, exportBeforeAfterPhoto, exportBeforeAfterStill, exportBeforeAfterVideo,
  type BAExportCommon, type BAOptions,
} from "@/lib/lab/beforeafter";
import { canShareFile, exportShareStill, shareFile } from "@/lib/lab/shareexport";

// ---------------------------------------------------------------- live split

/** A vertical line over the preview: drag it (or anywhere on the picture) to move the split. */
export function SplitOverlay({ value, onChange }: { value: number; onChange: (v: number) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const dragging = useRef(false);
  const at = (e: React.PointerEvent) => {
    const r = ref.current!.getBoundingClientRect();
    onChange(Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)));
  };
  return (
    <div ref={ref} data-testid="lab-split-overlay" className="absolute inset-0 cursor-ew-resize touch-none select-none"
      onPointerDown={e => { dragging.current = true; ref.current!.setPointerCapture(e.pointerId); at(e); }}
      onPointerMove={e => { if (dragging.current) at(e); }}
      onPointerUp={() => { dragging.current = false; }} onPointerCancel={() => { dragging.current = false; }}>
      <div className="pointer-events-none absolute inset-y-0 w-0" style={{ left: `${value * 100}%` }}>
        <div className="absolute inset-y-0 -left-px w-[2px] bg-white/95 shadow-[0_0_8px_rgba(0,0,0,0.5)]" />
        <div role="slider" aria-label="Before/after split" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(value * 100)} tabIndex={0}
          data-testid="lab-split-handle"
          onKeyDown={e => { if (e.key === "ArrowLeft") onChange(Math.max(0, value - 0.02)); if (e.key === "ArrowRight") onChange(Math.min(1, value + 0.02)); }}
          className="pointer-events-auto absolute left-0 top-1/2 flex h-11 w-11 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-white/95 text-[#18181b] shadow-[0_2px_10px_rgba(0,0,0,0.45)]">
          <svg width="20" height="12" viewBox="0 0 20 12" aria-hidden="true"><path d="M6 1 1 6l5 5zM14 1l5 5-5 5z" fill="currentColor" /></svg>
        </div>
      </div>
      <span className="glass pointer-events-none absolute bottom-3 left-3 rounded-full px-2.5 py-0.5 text-[11px] font-medium tracking-wide">Before</span>
      <span className="glass pointer-events-none absolute bottom-3 right-3 rounded-full px-2.5 py-0.5 text-[11px] font-medium tracking-wide">After</span>
    </div>
  );
}

/** Animates a 0..1 value toward `target` over ~180 ms, calling `onFrame` each step (no React re-render per frame). */
export function useCrossfade(target: number, onFrame: (v: number) => void, ms = 180) {
  const v = useRef(target);
  const cb = useRef(onFrame); cb.current = onFrame;
  useEffect(() => {
    const from = v.current, start = performance.now();
    if (from === target) return;
    let id = 0;
    const step = (now: number) => {
      const k = Math.min(1, (now - start) / ms), e = k * k * (3 - 2 * k);
      v.current = from + (target - from) * e;
      cb.current(v.current);
      if (k < 1) id = requestAnimationFrame(step);
    };
    id = requestAnimationFrame(step);
    return () => cancelAnimationFrame(id);
  }, [target, ms]);
  return v;
}

export function CompareBadge({ before }: { before: boolean }) {
  return (
    <span data-testid="lab-compare-badge" role="status"
      className="glass pointer-events-none absolute left-1/2 top-[76px] -translate-x-1/2 rounded-full px-3 py-1 text-xs font-medium">
      {before ? "Before" : "After"}
    </span>
  );
}

// ---------------------------------------------------------------- export

export type BAKind = "video" | "still-split" | "still-side";

/** runBeforeAfter resolves this when the person closes the share sheet: nothing was shared or downloaded, and no status should be shown. */
export const EXPORT_CANCELLED = "cancelled" as const;

/** Runs a before/after export and hands the file to the share sheet or a download. */
export async function runBeforeAfter(o: {
  kind: BAKind; src: Blob; video: boolean; base: string; common: BAExportCommon;
  decode: (b: Blob) => Promise<ImageBitmap>;
  download: (b: Blob, name: string) => unknown;
}): Promise<string | void> {
  const { kind, src, video, common } = o;
  let blob: Blob, name: string, notice: string | undefined;
  const tag = `${common.opts.mode}${common.opts.format === "original" ? "" : "_" + common.opts.format}`;
  if (kind === "video" && video) {
    const r = await exportBeforeAfterVideo(src, common);
    blob = r.blob; name = `${o.base}_before-after_${tag}.${r.ext}`; notice = r.notice;
  } else {
    const img = await o.decode(src);
    try {
      if (kind === "video") {
        const r = await exportBeforeAfterPhoto(img, common);
        blob = r.blob; name = `${o.base}_before-after_${tag}.${r.ext}`;
      } else {
        blob = await exportBeforeAfterStill(img, common, kind === "still-split" ? "split" : "side");
        name = `${o.base}_before-after_${kind === "still-split" ? "split" : "side"}.jpg`;
      }
    } finally { img.close(); }
  }
  const file = new File([blob], name, { type: blob.type });
  if (navigator.canShare?.({ files: [file] })) {
    try {
      const outcome = await shareFile(file);
      if (outcome === "cancelled") return EXPORT_CANCELLED;
      return notice;
    } catch { /* share failed: fall back to download */ }
  }
  await o.download(blob, name);
  return notice;
}

export type ShareStillDelivery = "shared" | "downloaded" | "cancelled";

/**
 * A rendered share still, ready to hand over. Sharing is deliberately a
 * separate step from preparing: iOS Safari only honours navigator.share
 * inside the tap that calls it, and rendering (decode, GPU, JPEG encode)
 * can take longer than the tap stays "recent" — so the file is made first,
 * then `share()` is called straight from the follow-up tap's handler.
 */
export interface PreparedShareStill {
  file: File;
  /** Whether the share sheet can take this file; when false, the follow-up action is `download()`. */
  canShare: boolean;
  /** Call synchronously from a tap handler — no awaits before it. Resolves "cancelled" when the sheet is closed. */
  share: () => Promise<ShareStillDelivery>;
  download: () => Promise<ShareStillDelivery>;
}

/** Renders the share export (a 9:16 before/after still with credit and recipe) into a ready file; shares/downloads nothing yet. */
export async function prepareShareStill(o: {
  src: Blob; base: string; common: BAExportCommon; recipeCode?: string | null;
  decode: (b: Blob) => Promise<ImageBitmap>;
  download: (b: Blob, name: string) => unknown;
}): Promise<PreparedShareStill> {
  const img = await o.decode(o.src);
  try {
    const r = await exportShareStill(img, o.common, o.recipeCode);
    const name = `${o.base}_share.jpg`;
    const file = new File([r.blob], name, { type: r.blob.type });
    return {
      file,
      canShare: canShareFile(file),
      share: () => shareFile(file),
      download: async () => { await o.download(r.blob, name); return "downloaded" as const; },
    };
  } finally { img.close(); }
}

function Pick<T extends string | number>({ value, options, onChange, testId }: {
  value: T; options: { id: T; label: string }[]; onChange: (v: T) => void; testId?: string;
}) {
  return (
    <div className="flex flex-wrap gap-1.5" data-testid={testId}>
      {options.map(o => (
        <button key={String(o.id)} type="button" aria-pressed={value === o.id} onClick={() => onChange(o.id)} data-testid={testId ? `${testId}-${o.id}` : undefined}
          className={`min-h-[44px] rounded-full border px-3 text-xs transition-colors duration-150 ${value === o.id ? "border-[var(--lab-accent)] text-[var(--lab-fg)]" : "border-[var(--lab-line)] text-[var(--lab-muted)] hover:border-[var(--lab-muted)]"}`}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

function Range({ label, value, min, max, step, unit, onChange, testId }: {
  label: string; value: number; min: number; max: number; step: number; unit: string; onChange: (v: number) => void; testId?: string;
}) {
  return (
    <label className="grid gap-1 text-xs text-[var(--lab-muted)]">
      <span className="flex justify-between">{label}<span className="font-mono tabular-nums text-[var(--lab-fg)]">{value}{unit}</span></span>
      <input type="range" min={min} max={max} step={step} value={value} onChange={e => onChange(Number(e.target.value))} data-testid={testId}
        className="lab-range" style={{ "--to": `${((value - min) / (max - min)) * 100}%` } as React.CSSProperties} />
    </label>
  );
}

/** The "Before/After" section of the export sheet. */
export function BeforeAfterExport({ video, lookName, duration, busy, run }: {
  video: boolean; lookName: string; duration: number; busy: boolean;
  run: (o: BAOptions, kind: BAKind, onProgress: (f: number) => void) => Promise<string | void>;
}) {
  const [o, setO] = useState<BAOptions>({ ...BA_DEFAULTS, lookName });
  const set = (p: Partial<BAOptions>) => setO(x => ({ ...x, ...p }));
  const [working, setWorking] = useState<BAKind | null>(null);
  const [progress, setProgress] = useState(0);
  const [status, setStatus] = useState<string | null>(null);
  const go = async (kind: BAKind) => {
    setWorking(kind); setStatus(null); setProgress(0);
    try { const note = await run(o, kind, setProgress); if (note === EXPORT_CANCELLED) setStatus(null); else setStatus(note ? `Before/after ready. ${note}` : "Before/after ready."); }
    catch (e) { setStatus((e as Error).message || "Export failed. Try again."); }
    finally { setWorking(null); }
  };
  const len = video ? duration : o.photoSeconds;
  const hint = BA_MODES.find(m => m.id === o.mode)?.hint;
  return (
    <div className="mt-3 grid gap-3 rounded-[10px] border border-[var(--lab-line)] p-3" data-testid="lab-ba-export">
      <div>
        <div className="text-sm font-medium">Before / After</div>
        <p className="text-xs text-[var(--lab-muted)]">The original next to this look, as a video{video ? " of the whole clip, frame for frame, with sound" : " loop"}.</p>
      </div>
      <Pick value={o.mode} options={BA_MODES} onChange={mode => set({ mode, photoSeconds: mode === "toggle" ? 6 : o.photoSeconds })} testId="lab-ba-mode" />
      {hint && <p className="-mt-1 text-xs text-[var(--lab-muted)]">{hint}</p>}
      {o.mode === "toggle" && (
        <div className="grid gap-2">
          <Range label="Cut every" value={o.toggleEvery} min={0.5} max={3} step={0.1} unit=" s" onChange={v => set({ toggleEvery: v })} testId="lab-ba-rhythm" />
          <Pick value={o.toggleFade ? "fade" : "cut"} options={[{ id: "cut", label: "Hard cut" }, { id: "fade", label: "Quick crossfade" }]} onChange={v => set({ toggleFade: v === "fade" })} testId="lab-ba-cut" />
        </div>
      )}
      {o.mode === "flip" && (
        <div className="grid gap-2">
          <Pick value={(o.flipEvery ?? 0) > 0 ? "every" : "once"} options={[{ id: "once", label: "Once" }, { id: "every", label: "Every few seconds" }]}
            onChange={v => set({ flipEvery: v === "every" ? 2 : 0 })} />
          {(o.flipEvery ?? 0) > 0
            ? <Range label="Flip every" value={o.flipEvery ?? 2} min={0.5} max={5} step={0.5} unit=" s" onChange={v => set({ flipEvery: v })} />
            : <Range label="Cut at" value={Number((o.flipAt ?? len / 2).toFixed(1))} min={0} max={Math.max(0.5, Number(len.toFixed(1)))} step={0.1} unit=" s" onChange={v => set({ flipAt: v })} />}
        </div>
      )}
      {!["flip", "toggle"].includes(o.mode) && (
        <div className="grid gap-2">
          <Range label="Line angle" value={o.angle} min={0} max={30} step={1} unit="°" onChange={v => set({ angle: v })} testId="lab-ba-angle" />
          <Pick value={o.handle ? "handle" : "line"} options={[{ id: "line", label: "Line only" }, { id: "handle", label: "Line + handle" }]} onChange={v => set({ handle: v === "handle" })} />
        </div>
      )}
      <div className="grid gap-1.5">
        <span className="text-xs text-[var(--lab-muted)]">Labels</span>
        <Pick value={o.labels} options={[{ id: "none", label: "None" }, { id: "beforeafter", label: "Before / After" }, { id: "look", label: "Look name" }]} onChange={labels => set({ labels })} testId="lab-ba-labels" />
      </div>
      <div className="grid gap-1.5">
        <span className="text-xs text-[var(--lab-muted)]">Format</span>
        <Pick value={o.format} options={BA_FORMATS} onChange={format => set({ format })} testId="lab-ba-format" />
        {o.format !== "original" && (
          <Pick value={o.fit} options={[{ id: "crop", label: "Centre-crop" }, { id: "fit", label: "Fit, blurred background" }]} onChange={fit => set({ fit })} testId="lab-ba-fit" />
        )}
      </div>
      <Pick value={o.size ?? 1080} options={[{ id: 1080, label: "1080p" }, { id: 720, label: "720p (faster)" }]} onChange={size => set({ size })} testId="lab-ba-size" />
      {!video && <Range label="Length" value={o.photoSeconds} min={4} max={8} step={1} unit=" s" onChange={v => set({ photoSeconds: v })} testId="lab-ba-length" />}
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={busy || !!working} onClick={() => go("video")} data-testid="lab-ba-go"
          className="min-h-[44px] rounded-full bg-[var(--lab-accent)] px-4 text-sm font-medium text-[var(--lab-accent-fg)] disabled:opacity-50">
          {working === "video" ? `Rendering ${Math.round(progress * 100)}%` : "Export video"}
        </button>
        {!video && (["still-split", "still-side"] as const).map(k => (
          <button key={k} type="button" disabled={busy || !!working} onClick={() => go(k)} data-testid={`lab-ba-${k}`}
            className="min-h-[44px] rounded-full border border-[var(--lab-line)] px-4 text-sm disabled:opacity-50">
            {working === k ? "Working…" : k === "still-split" ? "Split JPEG" : "Side-by-side JPEG"}
          </button>
        ))}
      </div>
      {status && <p className="text-xs" role="status" data-testid="lab-ba-status">{status}</p>}
    </div>
  );
}
