import { useEffect, useState } from "react";
import {
  FORMAT_INFO, SIZE_CHOICES, blockedReason, estimateBytes, exportSize, loadPhotoChoice, photoCaps, savePhotoChoice,
  type PhotoCaps, type PhotoChoice, type PhotoFormat,
} from "@/lib/lab/photoexport";
import { VIDEO_QUALITY, loadVideoChoice, maxEdgeFor, probeTenBit, saveVideoChoice, videoBitrate, type VideoChoice, type VideoQuality } from "@/lib/lab/video";

const fmtBytes = (b: number) => (b >= 1e9 ? `${(b / 1e9).toFixed(1)} GB` : b >= 1e6 ? `${Math.round(b / 1e6)} MB` : `${Math.max(1, Math.round(b / 1e3))} KB`);
const mp = (w: number, h: number) => `${Math.round(w * h / 1e5) / 10} MP`;

function Chips<T extends string>({ value, options, onChange, label, testId }: { value: T; options: { id: T; label: string; disabled?: boolean }[]; onChange: (v: T) => void; label: string; testId: string }) {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap gap-1.5">
      {options.map(o => (
        <button key={o.id} type="button" aria-pressed={value === o.id} disabled={o.disabled} onClick={() => onChange(o.id)} data-testid={`${testId}-${o.id}`}
          className={`min-h-[44px] min-w-[56px] rounded-full border px-3 text-xs disabled:opacity-40 ${value === o.id ? "border-[var(--lab-accent)] text-[var(--lab-fg)]" : "border-[var(--lab-line)] text-[var(--lab-muted)]"}`}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

const Row = ({ label, children }: { label: string; children: React.ReactNode }) => (
  <div className="grid gap-1.5"><div className="text-xs text-[var(--lab-muted)]">{label}</div>{children}</div>
);

/** "Format and size" for the finished photo: format, quality or bit depth, size, colour tag, estimated file size. */
export function PhotoFormatSection({ src, crop, onChange }: {
  /** Full source size (0 while unknown). */
  src: { w: number; h: number };
  crop: [number, number, number, number];
  onChange: (c: PhotoChoice) => void;
}) {
  const [c, setC] = useState<PhotoChoice>(() => loadPhotoChoice());
  const [caps, setCaps] = useState<PhotoCaps | null>(null);
  useEffect(() => { photoCaps().then(setCaps, () => setCaps(null)); }, []);
  // A remembered choice this browser can't write falls back to JPEG / 8-bit
  const fmt: PhotoFormat = caps && !caps.formats.includes(c.format) ? "jpeg" : c.format;
  const choice: PhotoChoice = { ...c, format: fmt, depth: caps && !caps.deep ? 8 : c.depth };
  useEffect(() => { onChange(choice); }, [JSON.stringify(choice)]); // eslint-disable-line react-hooks/exhaustive-deps
  const set = (p: Partial<PhotoChoice>) => setC(prev => { const n = { ...prev, ...p }; savePhotoChoice(n); return n; });
  const info = FORMAT_INFO[fmt];
  const known = src.w > 0;
  const cropLong = Math.max(src.w * crop[2], src.h * crop[3]);
  const sizes = SIZE_CHOICES.filter(s => s.choice.kind !== "long" || !known || s.choice.edge < cropLong);
  const out = known ? exportSize(src.w, src.h, crop, choice.size) : null;
  const blocked = out && caps ? blockedReason(choice, out.width, out.height, caps) : null;
  const upscale = choice.size === "x1.5" || choice.size === "x2";
  return (
    <details className="mb-3 rounded-[10px] border border-[var(--lab-line)] p-3" data-testid="lab-photo-format-section" open>
      <summary className="cursor-pointer list-none text-sm font-medium">
        Format and size
        <span className="ml-2 text-xs font-normal text-[var(--lab-muted)]" data-testid="lab-photo-summary">
          {info.label}{info.deep ? ` ${choice.depth}-bit` : ` ${Math.round(choice.quality * 100)}`}{out ? ` · ${out.width} × ${out.height} · about ${fmtBytes(estimateBytes(choice, out.width, out.height))}` : ""}
        </span>
      </summary>
      <div className="mt-3 grid gap-3">
        <Row label="Format">
          <Chips label="File format" testId="lab-photo-format" value={fmt} onChange={f => set({ format: f })}
            options={(caps?.formats ?? ["jpeg", "png", "tiff"]).map(f => ({ id: f, label: FORMAT_INFO[f].label }))} />
          <p className="text-xs text-[var(--lab-muted)]">{{
            jpeg: "Opens anywhere. Best for sharing.",
            png: "Lossless. Bigger files, for editing.",
            tiff: "Lossless, for print and editing apps (Photoshop, Lightroom, Affinity).",
            webp: "Smaller than JPEG at the same quality.",
            avif: "Smallest files. Newer apps only.",
            heic: "Small files. Best on Apple devices.",
          }[fmt]}</p>
        </Row>
        {info.lossy ? (
          <Row label={`Quality: ${Math.round(choice.quality * 100)}`}>
            <input type="range" min={50} max={100} step={1} value={Math.round(choice.quality * 100)} aria-label="Quality" data-testid="lab-photo-quality"
              onChange={e => set({ quality: Number(e.target.value) / 100 })} className="w-full accent-[var(--lab-accent)]" />
          </Row>
        ) : (
          <Row label="Bit depth">
            <Chips label="Bit depth" testId="lab-photo-depth" value={String(choice.depth) as "8" | "16"} onChange={d => set({ depth: Number(d) as 8 | 16 })}
              options={[{ id: "8", label: "8-bit" }, { id: "16", label: "16-bit", disabled: caps ? !caps.deep : false }]} />
            <p className="text-xs text-[var(--lab-muted)]">{choice.depth === 16
              ? "Keeps every tone of the film render, so skies and shadows stay smooth when you edit. About twice the file size."
              : "Standard for sharing and printing."}{caps && !caps.deep ? " 16-bit isn't available on this device." : ""}</p>
          </Row>
        )}
        {fmt === "tiff" && (
          <Row label="Compression">
            <Chips label="TIFF compression" testId="lab-photo-tiff" value={choice.tiffDeflate ? "deflate" : "none"} onChange={v => set({ tiffDeflate: v === "deflate" })}
              options={[{ id: "deflate", label: "Deflate (smaller)" }, { id: "none", label: "None (most compatible)" }]} />
          </Row>
        )}
        <Row label="Size">
          <select value={choice.size} onChange={e => set({ size: e.target.value as PhotoChoice["size"] })} aria-label="Size" data-testid="lab-photo-size"
            className="min-h-[44px] w-full min-w-0 rounded-lg border border-[var(--lab-line)] bg-[var(--lab-raised)] px-3 text-sm text-[var(--lab-fg)]">
            {sizes.map(s => {
              const o = known ? exportSize(src.w, src.h, crop, s.id) : null;
              return <option key={s.id} value={s.id}>{s.id === "original" ? "Original" : s.label}{o ? ` (${o.width} × ${o.height}, ${mp(o.width, o.height)})` : ""}</option>;
            })}
          </select>
          {upscale && <p className="text-xs text-[var(--lab-muted)]" data-testid="lab-photo-upscale-note">Makes a bigger file, not a sharper photo: no real detail is added. The photo is enlarged smoothly and lightly sharpened, and film grain is generated fresh at the new size.</p>}
        </Row>
        <div className="grid gap-0.5 text-xs text-[var(--lab-muted)]">
          <div>Colour: sRGB (profile embedded)</div>
          {out && <div data-testid="lab-photo-estimate">{out.width} × {out.height} · {mp(out.width, out.height)} · about {fmtBytes(estimateBytes(choice, out.width, out.height))}</div>}
          {blocked && <div className="text-[var(--lab-fg)]" role="alert">{blocked}</div>}
        </div>
      </div>
    </details>
  );
}

/** Video quality: preset, size (up to 4K) and 10-bit where the browser can encode it. */
export function VideoQualitySection({ src, onChange }: { src: { w: number; h: number }; onChange: (c: VideoChoice) => void }) {
  const [c, setC] = useState<VideoChoice>(() => loadVideoChoice());
  const [ten, setTen] = useState<string | null | undefined>(undefined);
  useEffect(() => { probeTenBit(Math.min(src.w || 1920, 3840), Math.min(src.h || 1080, 2160)).then(r => setTen(r?.label ?? null), () => setTen(null)); }, [src.w, src.h]);
  const choice: VideoChoice = { ...c, tenBit: c.tenBit && !!ten };
  useEffect(() => { onChange(choice); }, [JSON.stringify(choice)]); // eslint-disable-line react-hooks/exhaustive-deps
  const set = (p: Partial<VideoChoice>) => setC(prev => { const n = { ...prev, ...p }; saveVideoChoice(n); return n; });
  const edge = maxEdgeFor(choice), long = Math.max(src.w, src.h) || 1920;
  const s = Math.min(1, edge / long);
  const w = Math.round((src.w || 1920) * s / 2) * 2, h = Math.round((src.h || 1080) * s / 2) * 2;
  const rate = videoBitrate(w, h, 30, choice.quality, choice.tenBit ? "hevc" : "avc");
  return (
    <details className="mb-3 rounded-[10px] border border-[var(--lab-line)] p-3" data-testid="lab-video-quality-section" open>
      <summary className="cursor-pointer list-none text-sm font-medium">
        Video quality
        <span className="ml-2 text-xs font-normal text-[var(--lab-muted)]">{VIDEO_QUALITY[choice.quality].label} · {w} × {h}{choice.tenBit ? " · 10-bit" : ""}</span>
      </summary>
      <div className="mt-3 grid gap-3">
        <Row label="Quality">
          <Chips label="Video quality" testId="lab-video-quality" value={choice.quality} onChange={q => set({ quality: q as VideoQuality })}
            options={(Object.keys(VIDEO_QUALITY) as VideoQuality[]).map(q => ({ id: q, label: VIDEO_QUALITY[q].label }))} />
          <p className="text-xs text-[var(--lab-muted)]">{VIDEO_QUALITY[choice.quality].explain}.</p>
        </Row>
        <Row label="Size">
          <Chips label="Video size" testId="lab-video-size" value={choice.size} onChange={v => set({ size: v })}
            options={[{ id: "original", label: long > 1920 ? `Original (${Math.min(long, 4096) >= 3800 ? "4K" : `${Math.min(long, 4096)} px`})` : "Original" }, { id: "1080", label: "1080p", disabled: long <= 1920 }]} />
        </Row>
        {ten && (
          <label className="-mx-2 flex min-h-[44px] cursor-pointer items-center gap-3 rounded-lg px-2 text-sm hover:bg-[var(--lab-raised)]">
            <input type="checkbox" checked={choice.tenBit} onChange={e => set({ tenBit: e.target.checked })} data-testid="lab-video-10bit" className="h-5 w-5 accent-[var(--lab-accent)]" />
            10-bit colour <span className="text-xs text-[var(--lab-muted)]">({ten})</span>
          </label>
        )}
        <p className="text-xs text-[var(--lab-muted)]">
          {choice.tenBit ? "Smoother gradients and shadows. Some apps can't play 10-bit files. " : ""}About {fmtBytes(rate / 8 * 60)} per minute at 30 fps.
        </p>
      </div>
    </details>
  );
}
