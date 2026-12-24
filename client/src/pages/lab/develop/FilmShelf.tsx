import { useEffect, useMemo, useState } from "react";
import { DEFAULT_PARAMS, LOOKS, type LabParams } from "@/lib/lab/pipeline";
import { gallery } from "@/lib/lab/gallery";
import { decodeTo } from "@/lib/lab/pairs";
import { KSheet } from "@/components/shell/KSheet";
import { filmShelf, familyOf, lookCode, lookIso, lookTitle, processFor, type Canister } from "./film";
import { useLookThumbs, type SourcePixels } from "./thumbs";
import { haptic } from "@/lib/motion";

/** How long the "winding on" animation runs before the film loads. */
const WIND_MS = 850;

/**
 * The film-stock picker (prototype: "Film shelf"): canisters grouped by colour
 * negative, slide, B&W and motion picture. Tap one and its leader pulls out as
 * a film strip whose frames are your own photos developed through that stock
 * by Kinora's engine; Load film winds it on and applies the look.
 */
export function FilmShelf({
  open, onOpenChange, current, currentId, thumbSrc, base, onLoad,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  /** The look on the photo now. */
  current: string;
  /** The photo being edited (its own frame comes first on the strip). */
  currentId: string;
  thumbSrc: SourcePixels | null;
  /** The photo's own base settings, so frames match what Develop shows. */
  base: Partial<LabParams>;
  onLoad: (lookId: string) => void;
}) {
  const shelf = useMemo(() => filmShelf(), []);
  const [sel, setSel] = useState<string | null>(null);
  const [winding, setWinding] = useState(false);
  const [others, setOthers] = useState<SourcePixels[]>([]);

  // Start on the stock the photo already uses, if it is a film stock
  useEffect(() => {
    if (!open) return;
    setWinding(false);
    setSel(familyOf(current) ? current : null);
  }, [open, current]);

  // Two more of your photos for the strip, decoded small (photos only; nothing leaves the device)
  useEffect(() => {
    if (!open) return;
    let alive = true;
    gallery.list().then(async (list) => {
      const picks = list.filter((p) => p.id !== currentId && p.blob.type.startsWith("image/")).slice(0, 4);
      const out: SourcePixels[] = [];
      for (const p of picks) {
        if (out.length >= 2) break;
        try { out.push(await decodeTo(p.blob, { edge: 240 })); } catch { /* RAW or unreadable: skip */ }
      }
      if (alive) setOthers(out);
    }).catch(() => {});
    return () => { alive = false; };
  }, [open, currentId]);

  const can = sel ? shelf.flatMap((g) => g.cans).find((c) => c.look.id === sel) ?? null : null;

  return (
    <KSheet open={open} onOpenChange={onOpenChange} eyebrow="Develop · load a roll" title="Pick a film" testId="film-shelf">
      {can && (
        <Strip key={can.look.id} can={can} winding={winding} sources={[thumbSrc, ...others]} base={base}
          onLoad={() => {
            setWinding(true);
            haptic([6, 60, 6, 60, 6]);
            window.setTimeout(() => { onLoad(can.look.id); onOpenChange(false); }, WIND_MS);
          }} />
      )}
      {shelf.map(({ family, cans }) => (
        <div key={family.id} className="dk-shelf-g">
          <div className="dk-shelf-h">
            <span className="dk-sw" style={{ background: family.fam }} />
            <span className="dk-eyebrow-c">{family.label}</span>
            <span className="dk-fine">{cans.length} {cans.length === 1 ? "stock" : "stocks"}</span>
          </div>
          <div className="dk-shelf" role="group" aria-label={family.label}>
            {cans.map((c) => (
              <button
                key={c.look.id}
                type="button"
                className={`dk-can${sel === c.look.id ? " is-on" : ""}`}
                style={{ "--fam": c.family.fam, "--fam2": c.family.fam2, "--famink": c.family.ink } as React.CSSProperties}
                aria-pressed={sel === c.look.id}
                aria-label={`${c.code} ${c.title}${c.iso ? `, ISO ${c.iso}` : ""}, ${c.proc}, ${family.label}`}
                data-testid={`can-${c.look.id}`}
                onClick={() => { setSel(c.look.id); haptic(4); }}
              >
                <span className="dk-can-cap" />
                <span className="dk-can-body">
                  <span className="dk-can-iso">{c.iso ?? c.code}</span>
                  <span className="dk-can-code">{c.code}</span>
                  <span className="dk-can-name">{c.title}</span>
                  <span className="dk-can-proc">{c.proc} · 36 EXP</span>
                </span>
                <span className="dk-can-lip"><i style={{ "--base": c.family.base } as React.CSSProperties} /></span>
                <span className="dk-can-cap is-b" />
              </button>
            ))}
          </div>
        </div>
      ))}
      <p className="dk-fine">Every frame on the strip is your own photo, developed through that stock by Kinora's engine.</p>
    </KSheet>
  );
}

/** The pulled-out leader: film base, sprocket holes, edge print and three frames in the stock. */
function Strip({ can, winding, sources, base, onLoad }: {
  can: Canister; winding: boolean; sources: (SourcePixels | null)[]; base: Partial<LabParams>; onLoad: () => void;
}) {
  const [pulled, setPulled] = useState(false);
  useEffect(() => { const t = requestAnimationFrame(() => setPulled(true)); return () => cancelAnimationFrame(t); }, []);
  const f = can.family;
  const look = LOOKS.find((l) => l.id === can.look.id)!;
  const n = 17 + (Math.abs(hash(can.look.id)) % 12);
  return (
    <div className={`dk-fstrip-wrap${pulled ? " is-pulled" : ""}${winding ? " is-winding" : ""}`} aria-live="polite">
      <div className="dk-fstrip" style={{ "--base": f.base, "--edge": f.edge } as React.CSSProperties}>
        <span className="dk-fedge is-t">KINORA {can.code}{can.iso ? ` · ${can.iso}` : ""} · ▸{n} ▸{n}A</span>
        <div className="dk-fframes">
          {[0, 1, 2].map((i) => (
            <Frame key={i} src={sources[i] ?? null} lookId={can.look.id} base={base} n={n + i} name={can.title} />
          ))}
        </div>
        <span className="dk-fedge is-b"><Barcode seed={can.look.id} /><span>{can.proc} · {can.title.toUpperCase()} · {n + 1}A ▸</span></span>
      </div>
      <div className="dk-fwind" aria-hidden="true"><i /></div>
      <div className="dk-finfo">
        <div><span className="dk-lcd"><b>{can.code}</b></span> <b className="dk-serif" style={{ fontSize: 19 }}>{can.title}</b></div>
        <p>{f.label} · {can.iso ? `ISO ${can.iso} · ` : ""}{processFor(look)} · 36 exposures</p>
        <p className="dk-fine">{look.note}</p>
      </div>
      <button type="button" className="dk-btn-amber" onClick={onLoad} disabled={winding} data-testid="film-load">
        {winding ? "Winding on…" : "Load film"}
      </button>
    </div>
  );
}

function Frame({ src, lookId, base, n, name }: { src: SourcePixels | null; lookId: string; base: Partial<LabParams>; n: number; name: string }) {
  const bk = `|${base.unbake ?? 0}|${base.sourceGain ?? 1}|${base.exposure ?? 0}${base.autoGain ? `|${base.autoGain.map(v => v.toFixed(3)).join(",")}` : ""}`;
  const jobs = useMemo(() => [{ key: lookId + bk, params: { ...DEFAULT_PARAMS, ...base, look: lookId }, custom: null }], [lookId, bk]); // eslint-disable-line react-hooks/exhaustive-deps
  const thumbs = useLookThumbs(src, jobs);
  const url = thumbs[lookId + bk];
  if (!src) return <span className="dk-ff is-blank" aria-hidden="true"><i>{n}</i></span>;
  return (
    <span className="dk-ff">
      {url ? <img src={url} alt={`Frame ${n}: your photo in ${name}`} /> : <span className="dk-ff-dev" aria-hidden="true" />}
      <i>{n}</i>
    </span>
  );
}

/** A DX-style barcode, stable per stock (decoration on the edge print). */
function Barcode({ seed }: { seed: string }) {
  let h = Math.abs(hash(seed)), x = 0;
  const bars: { x: number; w: number }[] = [];
  while (x < 80) { const w = 1 + (h % 3); bars.push({ x, w }); x += w + 1 + ((h >> 3) % 2); h = (h * 1103515245 + 12345) & 0x7fffffff; }
  return (
    <svg className="dk-dx" viewBox="0 0 84 7" aria-hidden="true">
      {bars.map((b, i) => <rect key={i} x={b.x} y={0} width={b.w} height={7} fill="currentColor" />)}
    </svg>
  );
}

function hash(s: string) { let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0; return h; }

export { lookCode, lookTitle };
