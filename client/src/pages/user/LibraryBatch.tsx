import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { ClipboardPaste, Download, MapPin, Sparkles, Trash2, X } from "lucide-react";
import { KSheet } from "@/components/shell/KSheet";
import { gallery, library, useLibraryRevision, type GalleryItem, type SavedLook } from "@/lib/lab/gallery";
import { DEFAULT_PARAMS, LOOKS, LOOK_SECTIONS, sectionOf, type LabParams } from "@/lib/lab/pipeline";
import { lookKey, useLookPrefs } from "@/lib/lab/looklib";
import {
  choiceForTier, deliverFiles, downloadFiles, exportMany, lookChoiceName, pastePatch, readCopiedEdit, saveMany, withLook,
  type BatchExportProgress, type LookChoice,
} from "@/lib/lab/batch";
import { loadPhotoChoice, savePhotoChoice, type PhotoChoice, type SizeId } from "@/lib/lab/photoexport";
import { useLookThumbs } from "@/pages/lab/develop/thumbs";
import { useSample } from "@/pages/onboarding/samples";
import { haptic } from "@/lib/motion";
import { useAuth } from "@/hooks/use-auth";
import { TIER_CONFIG, normalizeTier } from "@shared/tiers";
import { Link, useLocation } from "wouter";
import { flagOn } from "@/lib/flags";
import { makeTrip } from "@/lib/trips/names";
import { invalidateTrips } from "@/lib/trips/useTrips";

/**
 * Library › Photos › Select: the batch bar. Put a look on every selected
 * photo, paste a copied edit, make a trip of them, export them all as
 * finished photos, or delete.
 * Each photo keeps its own crop and white balance; only the look travels.
 */
export function BatchBar({ items, all, onSelectAll, onDone, onChanged }: {
  items: GalleryItem[];
  all: boolean;
  onSelectAll: () => void;
  onDone: () => void;
  onChanged: (note: string) => void;
}) {
  const [sheet, setSheet] = useState<null | "look" | "export" | "delete" | "trip">(null);
  const [tripName, setTripName] = useState("");
  const [, navigate] = useLocation();
  const trips = flagOn("trips");
  const { user } = useAuth();
  const copied = readCopiedEdit();
  const n = items.length;
  const plural = (k: number) => `${k} photo${k === 1 ? "" : "s"}`;

  const paste = async () => {
    if (!copied || !n) return;
    const k = await saveMany(items, it => ({ params: { ...it.params, ...pastePatch(it.params, copied) } as LabParams, custom: copied.custom }));
    haptic("success");
    onChanged(`Pasted the edit from ${copied.from} onto ${plural(k)}.`);
  };

  // Portalled: the page's entrance animation transforms the main column, which would pin a fixed bar to it
  return (
    <>
      {createPortal(<div className="lib-batch dk-glass-hi" role="toolbar" aria-label={`${plural(n)} selected`} data-testid="library-batch">
        <div className="lib-batch-top">
          <b>{n ? `${n} selected` : "Tap photos to select"}</b>
          <button type="button" className="lib-batch-link" onClick={onSelectAll}>{all ? "Select none" : "Select all"}</button>
          <button type="button" className="dk-ibtn" aria-label="End selection" onClick={onDone}><X /></button>
        </div>
        <div className="lib-batch-acts">
          <button type="button" disabled={!n} onClick={() => setSheet("look")} data-testid="batch-look"><Sparkles /><span>Look</span></button>
          <button type="button" disabled={!n || !copied} onClick={paste} data-testid="batch-paste" title={copied ? `Paste the edit from ${copied.from}` : "Copy an edit in Develop first"}><ClipboardPaste /><span>Paste edit</span></button>
          {trips && <button type="button" disabled={!n} onClick={() => setSheet("trip")} data-testid="batch-trip" aria-label="Make a trip"><MapPin /><span>Trip</span></button>}
          <button type="button" disabled={!n} onClick={() => setSheet("export")} data-testid="batch-export"><Download /><span>Export</span></button>
          <button type="button" disabled={!n} onClick={() => setSheet("delete")} data-testid="batch-delete" className="is-danger"><Trash2 /><span>Delete</span></button>
        </div>
      </div>, document.body)}

      <LookPicker open={sheet === "look"} onClose={() => setSheet(null)} first={items[0] ?? null}
        onPick={async c => {
          setSheet(null);
          const k = await saveMany(items, it => withLook(it, c));
          haptic("success");
          onChanged(`${lookChoiceName(c)} is on ${plural(k)}. Open one to fine-tune it.`);
        }} />

      <ExportSheet open={sheet === "export"} onClose={() => setSheet(null)} items={items} onDone={note => { setSheet(null); onChanged(note); }} />

      <KSheet open={sheet === "trip"} onOpenChange={v => !v && setSheet(null)} eyebrow="Make a trip" title={`A trip of ${plural(n)}`}
        description="Photos with a location go on the map in the order you took them; the rest count on their day. It stays on this device." testId="batch-trip-sheet">
        <form className="lib-trip-form" onSubmit={e => {
          e.preventDefault();
          const id = makeTrip(tripName || "My trip", items.map(i => i.id));
          invalidateTrips(); haptic("success"); setSheet(null); setTripName("");
          navigate(`/trip/${encodeURIComponent(id)}`);
        }}>
          <label className="dk-flabel" htmlFor="trip-name">Trip name</label>
          <input id="trip-name" className="tp-where-in" value={tripName} onChange={e => setTripName(e.target.value)} placeholder="e.g. Japan, October" maxLength={60} autoComplete="off" data-testid="batch-trip-name" />
          <div className="lib-sheet-acts">
            <button type="button" className="dk-btn-ghost" onClick={() => setSheet(null)}>Cancel</button>
            <button type="submit" className="dk-btn-amber" data-testid="batch-trip-make">Make the trip</button>
          </div>
        </form>
      </KSheet>

      <KSheet open={sheet === "delete"} onOpenChange={v => !v && setSheet(null)} eyebrow="Delete" title={`Delete ${plural(n)}?`}
        description="They're removed from Kinora on this device, with their edits. This can't be undone. Copies already in Photos or Files stay." testId="batch-delete-sheet">
        <div className="lib-sheet-acts">
          <button type="button" className="dk-btn-ghost" onClick={() => setSheet(null)}>Keep them</button>
          <button type="button" className="dk-btn-danger" data-testid="batch-delete-confirm"
            onClick={async () => { for (const it of items) await gallery.remove(it.id); setSheet(null); onChanged(`Deleted ${plural(n)}.`); }}>Delete {plural(n)}</button>
        </div>
      </KSheet>
    </>
  );
}

type Tab = "mine" | (typeof LOOK_SECTIONS)[number];

/** Pick a look for the selection, each shown on the first selected photo. */
function LookPicker({ open, onClose, first, onPick }: { open: boolean; onClose: () => void; first: GalleryItem | null; onPick: (c: LookChoice) => void }) {
  const [saved, setSaved] = useState<SavedLook[]>([]);
  const rev = useLibraryRevision();
  useEffect(() => { if (open) library.list().then(setSaved).catch(() => setSaved([])); }, [open, rev]);
  const lp = useLookPrefs();
  const hidden = useMemo(() => new Set(lp.hidden), [lp.hidden]);
  const [tab, setTab] = useState<Tab>("Signature");
  useEffect(() => { if (open && saved.length) setTab(t => (t === "Signature" ? "mine" : t)); }, [open, saved.length]);

  const url = useMemo(() => (open && first ? URL.createObjectURL(first.blob) : null), [open, first]);
  useEffect(() => () => { if (url) URL.revokeObjectURL(url); }, [url]);
  const px = useSample(url, 220);

  const entries: { key: string; name: string; choice: LookChoice; params: LabParams; custom: SavedLook["custom"] }[] = useMemo(() => {
    if (tab === "mine") return saved.map(l => ({ key: `s:${l.id}`, name: l.name, choice: { kind: "saved", look: l } as LookChoice, params: { ...DEFAULT_PARAMS, ...l.params }, custom: l.custom ?? null }));
    return LOOKS.filter(l => sectionOf(l) === tab && !hidden.has(lookKey.builtin(l.id)))
      .map(l => ({ key: `b:${l.id}`, name: l.name, choice: { kind: "builtin", id: l.id } as LookChoice, params: { ...DEFAULT_PARAMS, look: l.id }, custom: null }));
  }, [tab, saved, hidden]);
  const jobs = useMemo(() => entries.map(e => ({ key: e.key, params: { ...e.params, grain: 0, halation: 0 }, custom: e.custom ?? null })), [entries]);
  const thumbs = useLookThumbs(open ? px : null, jobs);
  const tabs: [Tab, string][] = [...(saved.length ? [["mine", "My looks"] as [Tab, string]] : []), ...LOOK_SECTIONS.map(s => [s, s] as [Tab, string])];

  return (
    <KSheet open={open} onOpenChange={v => !v && onClose()} eyebrow="Batch" title="Put a look on them"
      description="Each photo keeps its own crop and white balance. Open any of them afterwards to fine-tune." testId="batch-look-sheet">
      <div className="lib-chips" role="tablist" aria-label="Look family">
        {tabs.map(([k, l]) => <button key={k} type="button" role="tab" aria-selected={tab === k} className="dk-chip" aria-checked={tab === k} onClick={() => setTab(k)}>{l}</button>)}
      </div>
      <div className="lib-lookgrid">
        {entries.map(e => (
          <button key={e.key} type="button" className="lib-lookcell" onClick={() => onPick(e.choice)} data-testid="batch-look-option">
            <span>{thumbs[e.key] ? <img src={thumbs[e.key]} alt="" /> : <i className="kob-dev" aria-hidden="true" />}</span>
            <b>{e.name}</b>
          </button>
        ))}
        {!entries.length && <p className="dk-fine">No looks here yet.</p>}
      </div>
    </KSheet>
  );
}

const SIZES: [SizeId, string][] = [["original", "Full"], ["long4096", "4096"], ["long2048", "2048"], ["long1080", "1080"]];

/** Export the selection as finished photos, one after another, then share or download them. */
function ExportSheet({ open, onClose, items, onDone }: { open: boolean; onClose: () => void; items: GalleryItem[]; onDone: (note: string) => void }) {
  const { user } = useAuth();
  const limit = TIER_CONFIG[normalizeTier(user?.tier)].maxExportLongEdge;
  const [choice, setChoice] = useState<PhotoChoice>(() => loadPhotoChoice());
  const [prog, setProg] = useState<BatchExportProgress | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [ctl, setCtl] = useState<AbortController | null>(null);
  // After a shared batch, the manifest waits here behind its own "Save list" action
  // (it is never part of the photo share itself); pendingNote is the result held with it.
  const [pendingManifest, setPendingManifest] = useState<File | null>(null);
  const [pendingNote, setPendingNote] = useState<string | null>(null);
  const set = (p: Partial<PhotoChoice>) => setChoice(c => { const n = { ...c, ...p }; savePhotoChoice(n); return n; });
  const photos = items.filter(i => i.blob.type.startsWith("image/"));
  const run = async () => {
    const c = new AbortController(); setCtl(c); setErr(null); setPendingManifest(null); setPendingNote(null);
    try {
      const { files, skipped, manifest } = await exportMany(photos, setProg, choiceForTier(choice, user?.tier), c.signal);
      setProg(null); setCtl(null);
      if (c.signal.aborted) { onDone(`Stopped. ${files.length} exported.`); return; }
      // Only the photos are shared/downloaded here — never the manifest (see exportMany).
      const how = await deliverFiles(files, "Kinora photos");
      if (how === "cancelled") return; // share sheet closed: nothing delivered, no message, sheet stays open
      const note = `${files.length} photo${files.length === 1 ? "" : "s"} ${how === "shared" ? "shared" : "saved"}${skipped.length ? `; ${skipped.length} skipped` : ""}.`;
      if (how === "downloaded" && manifest) await downloadFiles([manifest]); // the download path takes the list with it
      haptic("success");
      if (how === "shared" && manifest) { setPendingManifest(manifest); setPendingNote(note); return; }
      onDone(note);
    } catch (e) {
      setProg(null); setCtl(null); setErr((e as Error).message || "The export stopped.");
    }
  };
  const saveList = async () => {
    if (!pendingManifest || !pendingNote) return;
    await downloadFiles([pendingManifest]);
    onDone(`${pendingNote} List saved.`);
  };
  const pct = prog ? Math.round(((prog.index + prog.fraction) / Math.max(1, prog.total)) * 100) : 0;
  return (
    <KSheet open={open} onOpenChange={v => { if (!v && !prog) onClose(); }} eyebrow="Batch" title={`Export ${photos.length} photo${photos.length === 1 ? "" : "s"}`}
      description="Full quality with each photo's own edit, crop, grain and halation. Nothing uploads." testId="batch-export-sheet">
      <p className="dk-flabel">Size</p>
      <div className="dk-seg" role="radiogroup" aria-label="Size" style={{ "--n": SIZES.length, "--i": Math.max(0, SIZES.findIndex(s => s[0] === choice.size)) } as React.CSSProperties}>
        <span className="dk-seg-i" aria-hidden="true" />
        {SIZES.map(([v, l]) => <button key={v} type="button" role="radio" aria-checked={choice.size === v} onClick={() => set({ size: v })} disabled={!!prog}>{l}</button>)}
      </div>
      <p className="dk-flabel" style={{ marginTop: 14 }}>Format</p>
      <div className="dk-seg" role="radiogroup" aria-label="Format" style={{ "--n": 3, "--i": Math.max(0, ["jpeg", "png", "tiff"].indexOf(choice.format)) } as React.CSSProperties}>
        <span className="dk-seg-i" aria-hidden="true" />
        {(["jpeg", "png", "tiff"] as const).map(f => <button key={f} type="button" role="radio" aria-checked={choice.format === f} onClick={() => set({ format: f })} disabled={!!prog}>{f.toUpperCase()}</button>)}
      </div>
      {limit > 0 && <p className="dk-fine" style={{ marginTop: 10 }} data-testid="batch-free-size">Free exports are up to {limit} px on the long edge, so Full and 4096 save at {limit}. <Link href="/upgrade" className="underline">Full size comes with Plus</Link>.</p>}
      {items.length > photos.length && <p className="dk-fine" style={{ marginTop: 10 }}>Videos are skipped: export them one at a time from Develop.</p>}
      {prog ? (
        <div className="lib-exprog" role="status" aria-live="polite">
          <div className="lib-exbar"><i style={{ width: `${pct}%` }} /></div>
          <p className="dk-fine">Rendering {prog.index + 1} of {prog.total} · {pct}%</p>
          <button type="button" className="dk-btn-ghost" onClick={() => ctl?.abort()}>Stop after this one</button>
        </div>
      ) : pendingManifest ? (
        <div className="lib-exprog" role="status">
          <p className="dk-fine">{pendingNote} The file list (which look each photo got) is separate, so it can't get in the way of saving the photos.</p>
          <button type="button" className="dk-btn-amber lib-exgo" onClick={saveList} data-testid="batch-export-save-list">Save list</button>
          <button type="button" className="dk-btn-ghost" onClick={() => onDone(pendingNote!)}>Done without the list</button>
        </div>
      ) : (
        <button type="button" className="dk-btn-amber lib-exgo" onClick={run} disabled={!photos.length} data-testid="batch-export-go">Export {photos.length} photo{photos.length === 1 ? "" : "s"}</button>
      )}
      {err && <p className="dk-fine" style={{ color: "#FF7A5C" }} role="alert">{err}</p>}
    </KSheet>
  );
}
