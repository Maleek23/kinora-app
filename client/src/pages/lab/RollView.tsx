import { useEffect, useMemo, useState } from "react";
import { ArrowLeft, Film } from "lucide-react";
import { LOOKS } from "@/lib/lab/pipeline";
import type { GalleryItem } from "@/lib/lab/gallery";
import { renderThumb, toPixels } from "@/lib/lab/looklib";
import { isVideo } from "@/lib/lab/video";
import { rollStage, rolls, type LabRoll } from "@/lib/lab/shoot";
import { LabWaiting } from "./LabTime";
import { Bi } from "@/lib/i18n/features";
import { useCameraLookStrip } from "./cameraLooks";
import { LookDial } from "./ShootDials";

/**
 * A developed roll: every frame as a contact sheet through the roll's look.
 * Changing the look here changes it for the whole roll at once.
 */
export function RollView({ rollId, items, onBack, onOpen, onLook, lab, now = Date.now(), onDevelopNow }: {
  rollId: string; items: GalleryItem[]; onBack: () => void; onOpen: (i: GalleryItem) => void; onLook: (look: string) => void;
  /** The roll's lab record (ラボ時間): while it's at the lab the sheet stays undeveloped. */
  lab?: LabRoll; now?: number; onDevelopNow?: () => void;
}) {
  const frames = useMemo(() => [...items].sort((a, b) => a.created - b.created), [items]);
  const look = frames[0]?.params.look ?? "kinora-k1";
  const name = frames[0]?.rollName ?? "Roll";
  const { strip, thumbFor } = useCameraLookStrip("All");
  const [thumbs, setThumbs] = useState<Record<string, string>>({});
  const active = rolls.current();
  const stillShooting = active?.id === rollId;
  const waiting = rollStage(lab, now) !== "developed";

  // Render each frame through its own (shared) look; re-render when the roll's look changes
  useEffect(() => {
    let alive = true;
    (async () => {
      if (waiting) return; // nothing is rendered (or decoded) until the roll is back from the lab
      for (const f of frames) {
        if (!alive) return;
        if (isVideo(f.blob)) continue;
        try {
          const px = await toPixels(f.blob, 360);
          const url = renderThumb(px, f.params, f.custom ?? null);
          if (alive) setThumbs(t => ({ ...t, [f.id]: url }));
        } catch { /* unreadable frame: leave its slot blank */ }
        await new Promise(r => setTimeout(r, 0)); // keep the page responsive
      }
    })();
    return () => { alive = false; };
  }, [frames.map(f => `${f.id}:${f.params.look}`).join("|"), waiting]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="darkroom flex min-h-screen flex-col bg-[#0f0f10] text-[#ededee]" style={{ colorScheme: "dark" }}>
      <header className="flex items-center gap-2 border-b border-white/10 px-[max(16px,env(safe-area-inset-left))] py-3 pt-[max(12px,env(safe-area-inset-top))]">
        <button type="button" onClick={onBack} aria-label="Back to Develop" className="-ml-2 flex h-11 w-11 items-center justify-center rounded-full hover:bg-white/10"><ArrowLeft className="h-5 w-5" /></button>
        <Film className="h-4 w-4 text-white/70" />
        <h1 className="min-w-0 truncate text-sm font-medium" data-testid="roll-title">{name}</h1>
        <span className="ml-auto font-mono text-xs text-white/60">{frames.length} frame{frames.length === 1 ? "" : "s"}{stillShooting ? ` · ${active!.count}/${active!.size} shot` : ""}</span>
      </header>

      {waiting && lab ? (
        <main className="flex-1 px-[max(16px,env(safe-area-inset-left))] pb-[max(24px,env(safe-area-inset-bottom))] pt-4">
          <LabWaiting roll={lab} frames={frames.length} onDevelopNow={() => onDevelopNow?.()} />
        </main>
      ) : (<>
      {lab?.finishedAt && lab.labTime !== "now" && (
        <p className="px-[max(16px,env(safe-area-inset-left))] pt-3 text-xs text-amber-300/90" data-testid="lab-back"><Bi k="backFromLab" className="ml-2 text-white/50" /></p>
      )}
      <section className="px-[max(16px,env(safe-area-inset-left))] pt-4" aria-label="Develop the roll with">
        <p className="mb-2 text-xs text-white/60">Develop the whole roll with</p>
        <LookDial looks={strip.map(l => ({ id: l.id, label: l.name, thumb: thumbFor(l.id) }))} value={look} onChange={onLook} />
        <p className="mt-1 text-center text-sm" data-testid="roll-look">{LOOKS.find(l => l.id === look)?.name ?? "Custom look"}</p>
      </section>

      <main className="flex-1 px-[max(16px,env(safe-area-inset-left))] pb-[max(24px,env(safe-area-inset-bottom))] pt-4">
        {frames.length === 0 && <p className="py-16 text-center text-sm text-white/60">No frames on this roll yet.</p>}
        {/* contact sheet: frames on a strip of film with edge numbers */}
        <div className="grid grid-cols-2 gap-x-2 gap-y-3 rounded-[12px] bg-black p-3 sm:grid-cols-3 lg:grid-cols-6" data-testid="contact-sheet">
          {frames.map((f, i) => (
            <button key={f.id} type="button" onClick={() => onOpen(f)} aria-label={`Open frame ${i + 1}`}
              className="group flex flex-col gap-1 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-amber-300">
              <span className="relative block aspect-[3/2] overflow-hidden rounded-[3px] bg-white/5">
                {thumbs[f.id]
                  ? <img src={thumbs[f.id]} alt="" className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-[1.02]" draggable={false} />
                  : <span className="absolute inset-0 animate-pulse bg-white/5" aria-hidden />}
              </span>
              <span className="font-mono text-[10px] tracking-wider text-amber-300/80">{String(i + 1).padStart(2, "0")}A</span>
            </button>
          ))}
        </div>
      </main>
      </>)}
    </div>
  );
}
