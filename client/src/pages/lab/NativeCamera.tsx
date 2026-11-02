import { useEffect, useState } from "react";
import { X, RefreshCw, Minus, Plus } from "lucide-react";
import { DEFAULT_PARAMS, pickLook, type LabParams } from "@/lib/lab/pipeline";
import { SectionChips, looksFor, type LookFilter } from "./SectionChips";
import { KinoraCamera, readNativeFile, type CameraCapabilities, type CaptureFormat, type Lens } from "@/lib/native/camera";

const LENS_LABEL: Record<Lens, string> = { ultraWide: "0.5×", wide: "1×", tele: "Tele" };
const FORMAT_LABEL: Record<CaptureFormat, string> = { proraw: "ProRAW", bayer: "RAW", heif: "HEIF" };

/**
 * The iPhone app's camera. The live preview is drawn natively behind a
 * transparent web view; this component only draws the controls on top. RAW
 * shots are developed on the phone from untouched sensor data and land in the
 * gallery as RAW originals with the chosen look attached ("see it after").
 */
export function NativeCameraView({ onCapture, onClose }: {
  onCapture: (blob: Blob, params: LabParams) => void;
  onClose: () => void;
}) {
  const [caps, setCaps] = useState<CameraCapabilities | null>(null);
  const [lens, setLens] = useState<Lens>("wide");
  const [position, setPosition] = useState<"back" | "front">("back");
  const [format, setFormat] = useState<CaptureFormat>("proraw");
  const [look, setLook] = useState(DEFAULT_PARAMS.look);
  const [section, setSection] = useState<LookFilter>("All");
  const [bias, setBias] = useState(0);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Let the native preview show through: hide everything but these controls
  useEffect(() => {
    document.documentElement.classList.add("native-camera");
    return () => document.documentElement.classList.remove("native-camera");
  }, []);

  useEffect(() => {
    let alive = true;
    KinoraCamera.start({ lens, position })
      .then(c => {
        if (!alive) return;
        setCaps(c); setError(null);
        // Fall back to the best format this camera supports
        setFormat(f => (f === "proraw" && !c.proRaw ? (c.bayerRaw ? "bayer" : "heif") : f === "bayer" && !c.bayerRaw ? "heif" : f));
      })
      .catch(e => alive && setError((e as Error).message || "The camera couldn't start."));
    return () => { alive = false; };
  }, [lens, position]);
  useEffect(() => () => { KinoraCamera.stop().catch(() => {}); }, []);

  const changeBias = (d: number) => {
    const next = Math.max(caps?.exposureBias.min ?? -2, Math.min(caps?.exposureBias.max ?? 2, Math.round((bias + d) * 3) / 3));
    setBias(next);
    KinoraCamera.setControls({ exposureBias: next }).catch(() => {});
  };

  const shoot = async () => {
    if (busy) return;
    setBusy(format === "heif" ? "Saving…" : "Developing RAW…");
    try {
      const r = await KinoraCamera.capture({ format });
      const blob = await readNativeFile(r.developedPath);
      const params: LabParams = { ...DEFAULT_PARAMS, ...pickLook(DEFAULT_PARAMS, look) };
      onCapture(blob, r.raw ? { ...params, unbake: 0, sourceGain: r.gain } : params);
    } catch (e) { setError((e as Error).message || "The photo couldn't be taken."); }
    finally { setBusy(null); }
  };

  const formats = (["proraw", "bayer", "heif"] as CaptureFormat[]).filter(f =>
    f === "heif" || (f === "proraw" ? caps?.proRaw : caps?.bayerRaw));

  return (
    <div className="native-camera-ui darkroom fixed inset-0 z-[70] text-[#ededee]" style={{ colorScheme: "dark" }}>
      {error && <p className="glass absolute inset-x-6 top-1/3 rounded-[12px] p-4 text-center text-sm" role="alert">{error}</p>}

      <div className="pointer-events-none absolute inset-x-0 top-0 flex items-center gap-2 px-[max(12px,env(safe-area-inset-left))] pt-[max(12px,env(safe-area-inset-top))]">
        <button type="button" onClick={onClose} aria-label="Close camera" className="glass pointer-events-auto flex h-11 w-11 items-center justify-center rounded-full"><X className="h-5 w-5" /></button>
        <div className="glass pointer-events-auto ml-auto flex items-center gap-1 rounded-full p-1" role="radiogroup" aria-label="Capture format">
          {formats.map(f => (
            <button key={f} type="button" role="radio" aria-checked={format === f} onClick={() => setFormat(f)}
              className={`min-h-[44px] rounded-full px-3.5 text-sm ${format === f ? "bg-white text-black" : "hover:bg-white/10"}`}>{FORMAT_LABEL[f]}</button>
          ))}
        </div>
      </div>

      <div className="absolute inset-x-0 bottom-0 flex flex-col gap-2 px-[max(12px,env(safe-area-inset-left))] pb-[max(16px,env(safe-area-inset-bottom))]">
        {busy && <span className="glass self-center rounded-full px-3 py-1 text-xs">{busy}</span>}
        <div className="flex items-center justify-center gap-2">
          {position === "back" && (caps?.lenses ?? ["wide"]).length > 1 && (
            <div className="glass flex rounded-full p-1" role="radiogroup" aria-label="Lens">
              {(caps?.lenses ?? []).map(l => (
                <button key={l} type="button" role="radio" aria-checked={lens === l} onClick={() => setLens(l)}
                  className={`min-h-[44px] min-w-[44px] rounded-full px-2 text-sm ${lens === l ? "bg-white text-black" : "hover:bg-white/10"}`}>{LENS_LABEL[l]}</button>
              ))}
            </div>
          )}
          <div className="glass flex items-center rounded-full p-1" aria-label="Exposure">
            <button type="button" onClick={() => changeBias(-1 / 3)} aria-label="Darker" className="flex h-11 w-11 items-center justify-center rounded-full hover:bg-white/10"><Minus className="h-4 w-4" /></button>
            <span className="w-14 text-center font-mono text-sm tabular-nums">{bias > 0 ? "+" : ""}{bias.toFixed(1)}</span>
            <button type="button" onClick={() => changeBias(1 / 3)} aria-label="Brighter" className="flex h-11 w-11 items-center justify-center rounded-full hover:bg-white/10"><Plus className="h-4 w-4" /></button>
          </div>
        </div>
        <div className="glass flex flex-col gap-2 rounded-[16px] p-2">
          <SectionChips value={section} onChange={setSection} dark />
          <div className="-mx-1 flex gap-1.5 overflow-x-auto px-1">
            {looksFor(section).map(l => (
              <button key={l.id} type="button" onClick={() => setLook(l.id)} aria-pressed={look === l.id}
                className={`min-h-[40px] shrink-0 rounded-full px-3.5 text-sm ${look === l.id ? "bg-white text-black" : "text-white/85 hover:bg-white/10"}`}>
                {l.name}
              </button>
            ))}
          </div>
          <p className="px-1 text-xs text-white/70">The look is applied after the shot. RAW keeps everything the sensor saw.</p>
        </div>
        <div className="flex items-center justify-around px-6 pt-1">
          <span className="w-11" />
          <button type="button" onClick={shoot} disabled={!!busy || !caps} aria-label="Take photo" data-testid="lab-shutter"
            className="h-[72px] w-[72px] rounded-full border-4 border-white bg-white/90 shadow-[0_2px_16px_rgba(0,0,0,.4)] transition-transform duration-150 active:scale-95 disabled:opacity-40" />
          <button type="button" onClick={() => { setPosition(p => (p === "back" ? "front" : "back")); setLens("wide"); }} aria-label="Switch camera"
            className="glass flex h-11 w-11 items-center justify-center rounded-full"><RefreshCw className="h-5 w-5" /></button>
        </div>
      </div>
    </div>
  );
}
