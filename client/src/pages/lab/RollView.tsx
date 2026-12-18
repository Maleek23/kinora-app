import { useEffect, useMemo, useState } from "react";
import { ArrowLeft, Film, Image as ImageIcon, Clapperboard, Images } from "lucide-react";
import { canvasPng, drawContactSheet, renderRoll, revealVideo, type RevealFrame, type RevealMeta, type SheetSize } from "@/lib/lab/rollreveal";
import { choiceForTier, deliverFiles, downloadFiles, exportMany } from "@/lib/lab/batch";
import { loadPhotoChoice } from "@/lib/lab/photoexport";
import { useAuth } from "@/hooks/use-auth";
import { siteOrigin } from "@/lib/native/platform";
import { lookCode } from "./develop/film";
import { LOOKS } from "@/lib/lab/pipeline";
import type { GalleryItem } from "@/lib/lab/gallery";
import { renderThumbAsync, toPixels } from "@/lib/lab/looklib";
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
          const url = await renderThumbAsync(px, f.params, f.custom ?? null);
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

      {frames.some(f => !isVideo(f.blob)) && !stillShooting && (
        <RollShare frames={frames} meta={{
          rollName: name, lookName: LOOKS.find(l => l.id === look)?.name ?? "your look", lookCode: lookCode(LOOKS.find(l => l.id === look)?.name),
          date: new Date(lab?.finishedAt ?? frames[frames.length - 1]?.created ?? now).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }),
          link: siteOrigin(), total: frames.length,
        }} />
      )}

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

/**
 * Share the roll: a contact sheet (post or story) and a 9:16 develop-reveal
 * video, made on the device from the roll's own frames.
 */
export function RollShare({ frames, meta, resolve }: {
  frames: GalleryItem[]; meta: RevealMeta;
  /** Full-quality frames when `frames` are only light previews (a shared roll's grid): fetched on the first action. */
  resolve?: () => Promise<GalleryItem[]>;
}) {
  const { user } = useAuth();
  const [busy, setBusy] = useState<null | string>(null);
  const [pct, setPct] = useState(0);
  const [msg, setMsg] = useState<string | null>(null);
  // A shared batch's manifest waits here behind its own "Save list" action (never inside the photo share).
  const [listFile, setListFile] = useState<File | null>(null);
  const cache = useMemo(() => ({ key: "", frames: null as RevealFrame[] | null }), []);
  const key = frames.map(f => `${f.id}:${f.params.look}`).join("|");
  const rendered = async () => {
    if (cache.key === key && cache.frames) return cache.frames;
    const r = await renderRoll(resolve ? await resolve() : frames, f => setPct(Math.round(f * 40)));
    cache.key = key; cache.frames = r;
    return r;
  };
  const slug = meta.rollName.replace(/[^\w-]+/g, "_").slice(0, 40) || "roll";
  const sheet = async (size: SheetSize) => {
    setBusy(size === "post" ? "sheet" : "story"); setMsg(null); setPct(0);
    try {
      const r = await rendered();
      const png = await canvasPng(drawContactSheet(r, meta, size));
      const how = await deliverFiles([new File([png], `${slug}_contact_sheet_${size}.png`, { type: "image/png" })], meta.rollName);
      setMsg(how === "shared" ? "Shared." : how === "downloaded" ? "Saved." : null);
    } catch (e) { setMsg((e as Error).message || "Couldn't make the contact sheet."); }
    finally { setBusy(null); }
  };
  /** Every frame as its own full-quality file (each with its own edit, crop, grain and halation). */
  const photos = async () => {
    setBusy("photos"); setMsg(null); setPct(0); setListFile(null);
    try {
      const { files, skipped, manifest } = await exportMany(resolve ? await resolve() : frames, p => setPct(Math.round(((p.index + p.fraction) / Math.max(1, p.total)) * 100)), choiceForTier(loadPhotoChoice(), user?.tier));
      if (!files.length) { setMsg("No photos on this roll to save."); return; }
      // Only the photos are shared/downloaded here — never the manifest (see exportMany).
      const how = await deliverFiles(files, meta.rollName);
      if (how === "cancelled") { setMsg(null); return; } // share sheet closed: nothing delivered, no message
      if (how === "downloaded" && manifest) await downloadFiles([manifest]); // the download path takes the list with it
      if (how === "shared") setListFile(manifest);
      setMsg(`${files.length} photo${files.length === 1 ? "" : "s"} ${how === "shared" ? "shared" : "saved"}${skipped.length ? `; ${skipped.length} skipped (videos export from Develop)` : ""}.`);
    } catch (e) { setMsg((e as Error).message || "Couldn't save the photos."); }
    finally { setBusy(null); }
  };
  const saveList = async () => {
    if (!listFile) return;
    await downloadFiles([listFile]);
    setListFile(null);
    setMsg("List saved.");
  };
  const video = async () => {
    setBusy("video"); setMsg(null); setPct(0);
    try {
      const r = await rendered();
      const { blob, ext } = await revealVideo(r, meta, f => setPct(40 + Math.round(f * 60)));
      const how = await deliverFiles([new File([blob], `${slug}_reveal.${ext}`, { type: blob.type })], meta.rollName);
      setMsg(how === "shared" ? "Shared." : how === "downloaded" ? "Saved." : null);
    } catch (e) { setMsg((e as Error).message || "Couldn't make the reveal video."); }
    finally { setBusy(null); }
  };
  return (
    <section className="mx-[max(16px,env(safe-area-inset-left))] mt-4 rounded-[14px] border border-amber-300/25 bg-amber-300/[0.06] p-3" aria-label="Share the roll" data-testid="roll-share">
      <p className="text-sm font-medium">Share the roll</p>
      <p className="mt-0.5 text-xs text-white/60">Save every frame as its own photo, or share the roll as one contact sheet or a vertical video of it developing. Made on this device.</p>
      <button type="button" disabled={!!busy} onClick={photos} className="mt-3 flex w-full items-center justify-center gap-2 rounded-[10px] bg-amber-300 px-3 py-3 text-sm font-semibold text-black disabled:opacity-50" data-testid="roll-save-photos">
        <Images className="h-5 w-5" aria-hidden /> Save {frames.filter(f => !isVideo(f.blob)).length} photos
      </button>
      <div className="mt-2 grid grid-cols-3 gap-2">
        <button type="button" disabled={!!busy} onClick={() => sheet("post")} className="flex flex-col items-center gap-1 rounded-[10px] bg-white/[0.06] px-2 py-2.5 text-xs disabled:opacity-50" data-testid="roll-share-sheet">
          <ImageIcon className="h-5 w-5 text-amber-300" aria-hidden /> Contact sheet
        </button>
        <button type="button" disabled={!!busy} onClick={() => sheet("story")} className="flex flex-col items-center gap-1 rounded-[10px] bg-white/[0.06] px-2 py-2.5 text-xs disabled:opacity-50" data-testid="roll-share-story">
          <ImageIcon className="h-5 w-5 text-amber-300" aria-hidden /> Story sheet
        </button>
        <button type="button" disabled={!!busy} onClick={video} className="flex flex-col items-center gap-1 rounded-[10px] bg-white/[0.06] px-2 py-2.5 text-xs disabled:opacity-50" data-testid="roll-share-video">
          <Clapperboard className="h-5 w-5 text-amber-300" aria-hidden /> Reveal video
        </button>
      </div>
      {busy && <p role="status" className="mt-2 font-mono text-xs text-amber-300/90">{busy === "video" ? "Developing the reveal" : busy === "photos" ? "Exporting the photos" : "Laying out the sheet"} · {pct}%</p>}
      {msg && !busy && <p role="status" className="mt-2 text-xs text-white/70">{msg}</p>}
      {listFile && !busy && (
        <button type="button" onClick={saveList} className="mt-2 flex w-full items-center justify-center gap-2 rounded-[10px] bg-white/[0.06] px-3 py-2.5 text-xs" data-testid="roll-save-list">
          Save list (which look each photo got)
        </button>
      )}
    </section>
  );
}
