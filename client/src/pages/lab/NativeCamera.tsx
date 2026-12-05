import { useEffect, useRef, useState } from "react";
import { X, RefreshCw, Eye, EyeOff, Film, Shuffle } from "lucide-react";
import { DEFAULT_PARAMS, pickLook, type LabParams } from "@/lib/lab/pipeline";
import { SectionChips, surpriseStyle, type LookFilter } from "./SectionChips";
import { useCameraLookStrip } from "./cameraLooks";
import { ExposureDial, LookDial } from "./ShootDials";
import { finishLabRoll, labPrefs, labRollFrom, rolls, surpriseLook, tick, type LabTime, type Roll } from "@/lib/lab/shoot";
import { labRolls } from "@/lib/lab/gallery";
import { LabTimePicker } from "./LabTime";
import { SoundButton } from "./SoundSettings";
import { cue } from "@/lib/sound";
import { LOOKS } from "@/lib/lab/pipeline";
import type { CaptureOpts } from "./Camera";
import { KinoraCamera, readNativeFile, type CameraCapabilities, type CaptureFormat, type Lens } from "@/lib/native/camera";
import { bakeLiveCube, bakeStillCube, floatsToBase64, LIVE_CUBE_SIZE, type LiveInputSpace } from "@/lib/native/livelut";

const LENS_LABEL: Record<Lens, string> = { ultraWide: "0.5×", wide: "1×", tele: "Tele" };
const FORMAT_LABEL: Record<CaptureFormat, string> = { proraw: "ProRAW", bayer: "RAW", heif: "HEIF" };
/** Exposure the native RAW development pulls down by (one stop); Develop restores it. */
const RAW_GAIN = 2;

/**
 * The iPhone app's camera (Shoot v2). The feed is drawn natively behind a
 * transparent web view, through a colour cube that carries the chosen look, so
 * the viewfinder shows the finished picture ("Look live"), or the plain feed
 * ("See it after"). On iPhones that record Apple Log the feed is log and the cube
 * decodes it; elsewhere it's Rec.709 video. Each shot keeps the RAW (re-editable
 * in Develop) and also saves a graded copy to Photos.
 */
export function NativeCameraView({ onCapture, onClose, onRollDone }: {
  onCapture: (blob: Blob, params: LabParams, opts?: CaptureOpts) => void;
  onClose: () => void;
  onRollDone?: (rollId: string) => void;
}) {
  const [caps, setCaps] = useState<CameraCapabilities | null>(null);
  const [lens, setLens] = useState<Lens>("wide");
  const [position, setPosition] = useState<"back" | "front">("back");
  const [format, setFormat] = useState<CaptureFormat>("proraw");
  const [mode, setMode] = useState<"photo" | "roll" | "video">(() => (rolls.current() ? "roll" : "photo"));
  const [roll, setRoll] = useState<Roll | null>(() => rolls.current());
  const [rollSize, setRollSize] = useState<24 | 36>(36);
  const [pickedLook, setLook] = useState(DEFAULT_PARAMS.look);
  // In Roll mode the roll decides the look
  const look = mode === "roll" && roll ? roll.look : pickedLook;
  const [strength, setStrength] = useState(1);
  const [section, setSection] = useState<LookFilter>("All");
  const { strip, thumbFor } = useCameraLookStrip(section);
  const [liveLook, setLiveLook] = useState(true);
  const [cubeReady, setCubeReady] = useState(false);
  const [bias, setBias] = useState(0);
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [recording, setRecording] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const bakeRun = useRef(0);

  const lookParams = (): LabParams => ({ ...DEFAULT_PARAMS, ...pickLook(DEFAULT_PARAMS, look), lookStrength: strength });
  const inputSpace: LiveInputSpace = caps?.liveInputSpace ?? "rec709";

  // Let the native preview show through: hide everything but these controls
  useEffect(() => {
    document.documentElement.classList.add("native-camera");
    return () => document.documentElement.classList.remove("native-camera");
  }, []);

  useEffect(() => {
    let alive = true;
    setCubeReady(false);
    KinoraCamera.start({ lens, position, appleLog: true })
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

  // Bake and send the cubes whenever the look, its strength or the camera's input changes
  useEffect(() => {
    if (!caps) return;
    const run = ++bakeRun.current;
    const t = setTimeout(async () => {
      try {
        const p = lookParams();
        const live = await bakeLiveCube(p, null, inputSpace);
        if (run !== bakeRun.current) return; // a newer look is on its way
        await KinoraCamera.setLiveLut({ size: LIVE_CUBE_SIZE, data: floatsToBase64(live), inputSpace });
        setCubeReady(true);
        const raw = bakeStillCube(p, null, true, RAW_GAIN), heif = bakeStillCube(p, null, false, 1);
        if (run !== bakeRun.current) return;
        await KinoraCamera.setStillLut({ size: LIVE_CUBE_SIZE, data: floatsToBase64(raw), kind: "raw" });
        await KinoraCamera.setStillLut({ size: LIVE_CUBE_SIZE, data: floatsToBase64(heif), kind: "heif" });
      } catch { /* an older app build without live looks: the plain feed stays */ }
    }, 120);
    return () => clearTimeout(t);
  }, [caps, look, strength, inputSpace]); // eslint-disable-line react-hooks/exhaustive-deps

  // "See it after" on a roll keeps the viewfinder plain
  const showLook = mode === "roll" && roll ? !roll.seeAfter : liveLook;
  useEffect(() => {
    if (caps) KinoraCamera.setLiveLookEnabled({ enabled: showLook }).catch(() => {});
  }, [caps, showLook]);

  const setExposure = (v: number) => {
    const next = Math.max(caps?.exposureBias.min ?? -2, Math.min(caps?.exposureBias.max ?? 2, Math.round(v * 3) / 3));
    setBias(next);
    KinoraCamera.setControls({ exposureBias: next }).catch(() => {});
  };
  const [rollLab, setRollLabState] = useState<LabTime>(labPrefs.get);
  const setRollLab = (t: LabTime) => { setRollLabState(t); labPrefs.set(t); };
  const startRoll = (surprise: boolean) => {
    const id = surprise ? surpriseLook(strip.map(l => l.id)) : pickedLook;
    const r = rolls.start(id, LOOKS.find(l => l.id === id)?.name ?? "Roll", rollSize, !liveLook, surprise, rollLab);
    labRolls.put(labRollFrom(r));
    setRoll(r); tick(true);
  };
  const finishRoll = async () => {
    if (!roll) return;
    rolls.save(null); const id = roll.id, had = roll.count > 0; setRoll(null);
    if (had) { await labRolls.put(finishLabRoll(labRollFrom(roll), Date.now())); cue("rewind"); onRollDone?.(id); }
    else labRolls.remove(id);
  };

  const flash = (msg: string) => { setNotice(msg); setTimeout(() => setNotice(n => (n === msg ? null : n)), 2600); };

  const shoot = async () => {
    if (busy) return;
    setBusy(format === "heif" ? "Saving…" : "Developing RAW…");
    try {
      const r = await KinoraCamera.capture({ format, saveGraded: true });
      const blob = await readNativeFile(r.developedPath);
      const params = lookParams();
      const shot = r.raw ? { ...params, unbake: 0, sourceGain: r.gain } : params;
      if (mode === "roll" && roll) {
        const n = roll.count + 1;
        onCapture(blob, shot, { stay: true, rollId: roll.id, rollName: roll.name, name: `${roll.name} · ${String(n).padStart(2, "0")}` });
        const next = { ...roll, count: n };
        // iOS plays its own shutter sound for a capture, so Kinora adds only the advance and rewind
        if (n >= roll.size) { await labRolls.put(finishLabRoll(labRollFrom(next), Date.now())); rolls.save(null); setRoll(null); cue("rewind"); onRollDone?.(roll.id); }
        else { rolls.save(next); setRoll(next); labRolls.put(labRollFrom(next)); cue("advance"); }
      } else { onCapture(blob, shot); cue("advance"); }
      if (r.gradedSaved) flash("Graded copy saved to Photos · RAW kept in Develop");
    } catch (e) { setError((e as Error).message || "The photo couldn't be taken."); }
    finally { setBusy(null); }
  };

  const record = async () => {
    try {
      if (!recording) {
        await KinoraCamera.startRecording();
        setRecording(true);
      } else {
        setBusy("Finishing video…");
        const r = await KinoraCamera.stopRecording();
        setRecording(false);
        flash(`Video saved to Photos · ${Math.round(r.duration)} s`);
      }
    } catch (e) { setRecording(false); setError((e as Error).message || "Recording didn't work."); }
    finally { setBusy(null); }
  };

  const formats = (["proraw", "bayer", "heif"] as CaptureFormat[]).filter(f =>
    f === "heif" || (f === "proraw" ? caps?.proRaw : caps?.bayerRaw));
  const badge = showLook && cubeReady ? (inputSpace === "apple-log" ? "Live look · Apple Log" : "Live look") : null;

  return (
    <div className="native-camera-ui darkroom fixed inset-0 z-[70] text-[#ededee]" style={{ colorScheme: "dark" }}>
      {error && <p className="glass absolute inset-x-6 top-1/3 rounded-[12px] p-4 text-center text-sm" role="alert">{error}</p>}

      <div className="pointer-events-none absolute inset-x-0 top-0 flex flex-col gap-1.5 px-[max(12px,env(safe-area-inset-left))] pt-[max(10px,env(safe-area-inset-top))]">
        <div className="relative z-30 flex items-center gap-1.5">
          <button type="button" onClick={onClose} aria-label="Close camera" className="glass pointer-events-auto flex h-9 min-h-0 w-9 items-center justify-center rounded-full"><X className="h-4 w-4" /></button>
          <button type="button" onClick={() => setLiveLook(x => !x)} aria-pressed={liveLook}
            className="glass pointer-events-auto flex min-h-[32px] items-center gap-1.5 rounded-full px-3 text-[12px]">
            {liveLook ? <Eye className="h-4 w-4" /> : <EyeOff className="h-4 w-4" />}{liveLook ? "Look live" : "See it after"}
          </button>
          <div className="glass pointer-events-auto rounded-full p-0.5"><SoundButton /></div>
          {mode !== "video" && (
            <div className="glass pointer-events-auto ml-auto flex items-center gap-0.5 rounded-full p-0.5" role="radiogroup" aria-label="Capture format">
              {formats.map(f => (
                <button key={f} type="button" role="radio" aria-checked={format === f} onClick={() => setFormat(f)}
                  className={`min-h-[30px] rounded-full px-2.5 text-[11.5px] ${format === f ? "bg-white text-black" : "text-white/80 hover:bg-white/10"}`}>{FORMAT_LABEL[f]}</button>
              ))}
            </div>
          )}
        </div>
        {badge && <span className="glass self-start rounded-full px-2.5 py-1 text-[11px]" data-testid="live-look-badge">{badge}</span>}
        {recording && <span className="glass self-start rounded-full px-3 py-1 text-xs text-red-300" role="status">● Recording with the look</span>}
      </div>

      <div className="absolute inset-x-0 bottom-0 flex flex-col gap-1.5 px-[max(10px,env(safe-area-inset-left))] pb-[max(14px,env(safe-area-inset-bottom))]">
        {(busy || notice) && <span className="glass self-center rounded-full px-3 py-1 text-xs" role="status">{busy ?? notice}</span>}
        <div className="flex items-center justify-center gap-1.5">
          {position === "back" && (caps?.lenses ?? ["wide"]).length > 1 && (
            <div className="glass flex rounded-full p-0.5" role="radiogroup" aria-label="Lens">
              {(caps?.lenses ?? []).map(l => (
                <button key={l} type="button" role="radio" aria-checked={lens === l} onClick={() => setLens(l)} disabled={recording}
                  className={`min-h-[30px] min-w-[34px] rounded-full px-1.5 font-mono text-[11.5px] ${lens === l ? "bg-white text-black" : "text-white/80 hover:bg-white/10"}`}>{LENS_LABEL[l]}</button>
              ))}
            </div>
          )}
          <div className="glass min-w-[200px] flex-1 rounded-full px-1 pb-0.5"><ExposureDial value={bias} onChange={setExposure} /></div>
        </div>
        <div className="glass flex flex-col gap-1 rounded-[14px] px-1.5 pb-1.5 pt-1.5">
          <SectionChips value={section} onChange={setSection} dark onSurprise={() => setLook(surpriseStyle(section))} />
          {mode === "roll" && roll
            ? (
              <div className="flex items-center gap-1.5 px-1 text-[12px]" data-testid="roll-counter">
                <Film className="h-3.5 w-3.5" /><span className="font-mono tabular-nums">{String(roll.count).padStart(2, "0")}/{roll.size}</span>
                <span className="truncate text-white/75">{roll.seeAfter ? "Look hidden until developed" : roll.name}</span>
                <button type="button" onClick={finishRoll} className="ml-auto min-h-[28px] rounded-full bg-white/10 px-2.5 text-[11px] hover:bg-white/20">{roll.count ? "Develop roll" : "Cancel roll"}</button>
              </div>
            )
            : <LookDial looks={strip.map(l => ({ id: l.id, label: l.name, thumb: thumbFor(l.id) }))} value={pickedLook} onChange={setLook} />}
          {mode === "roll" && !roll && (
            <div className="flex flex-wrap items-center gap-1.5 px-0.5">
              <div className="flex rounded-full bg-white/10 p-0.5" role="radiogroup" aria-label="Exposures">
                {([24, 36] as const).map(n => (
                  <button key={n} type="button" role="radio" aria-checked={rollSize === n} onClick={() => setRollSize(n)}
                    className={`min-h-[30px] rounded-full px-3 text-[12px] ${rollSize === n ? "bg-white text-black" : "text-white/80"}`}>{n} exp.</button>
                ))}
              </div>
              <div className="w-full"><LabTimePicker value={rollLab} onChange={setRollLab} /></div>
              <button type="button" onClick={() => startRoll(false)} className="min-h-[36px] rounded-full bg-white px-4 text-[12.5px] font-medium text-black">Load roll</button>
              <button type="button" onClick={() => startRoll(true)} className="flex min-h-[36px] items-center gap-1.5 rounded-full border border-white/25 px-3 text-[12px]"><Shuffle className="h-3.5 w-3.5" /> Surprise me</button>
            </div>
          )}
          <label className="flex items-center gap-2 px-1 text-[11px] text-white/75">
            Strength
            <input type="range" min={0} max={1} step={0.05} value={strength} onChange={e => setStrength(Number(e.target.value))}
              aria-label="Look strength" className="h-7 flex-1 accent-white" />
            <span className="w-9 text-right font-mono tabular-nums">{Math.round(strength * 100)}%</span>
          </label>
          <p className="px-1 text-[10.5px] leading-snug text-white/55" data-testid="native-camera-note">
            {mode !== "video"
              ? `${showLook ? "Live preview shows colour; texture (grain, halation, leaks, skin detail) is added when you develop. " : ""}RAW keeps everything the sensor saw for Develop; the graded copy in Photos is colour only.`
              : "Video records with the look's colour baked in (no grain or halation) and saves to Photos."}
          </p>
        </div>
        <div className="flex items-center justify-around px-6 pt-1">
          {caps
            ? (
              <div className="glass flex rounded-full p-0.5" role="radiogroup" aria-label="Mode">
                {(caps.video ? (["photo", "roll", "video"] as const) : (["photo", "roll"] as const)).map(m => (
                  <button key={m} type="button" role="radio" aria-checked={mode === m} onClick={() => setMode(m)} disabled={recording}
                    className={`min-h-[30px] rounded-full px-2.5 text-[12px] font-medium capitalize ${mode === m ? "bg-white text-black" : "text-white/80 hover:bg-white/10"}`}>{m}</button>
                ))}
              </div>
            )
            : <span className="w-11" />}
          {mode !== "video"
            ? <button type="button" onClick={shoot} disabled={!!busy || !caps || (mode === "roll" && !roll)} aria-label="Take photo" data-testid="lab-shutter"
                className="h-[66px] w-[66px] rounded-full border-[3px] border-white bg-white/90 shadow-[0_2px_16px_rgba(0,0,0,.4)] transition-transform duration-150 active:scale-95 disabled:opacity-40" />
            : <button type="button" onClick={record} disabled={!!busy || !caps} aria-label={recording ? "Stop recording" : "Start recording"} aria-pressed={recording}
                className="flex h-[66px] w-[66px] items-center justify-center rounded-full border-[3px] border-white transition-transform duration-150 active:scale-95 disabled:opacity-40">
                <span className={recording ? "h-6 w-6 rounded-md bg-red-500" : "h-[52px] w-[52px] rounded-full bg-red-500"} />
              </button>}
          <button type="button" onClick={() => { setPosition(p => (p === "back" ? "front" : "back")); setLens("wide"); }} aria-label="Switch camera" disabled={recording}
            className="glass flex h-10 min-h-0 w-10 items-center justify-center rounded-full"><RefreshCw className="h-4 w-4" /></button>
        </div>
      </div>
    </div>
  );
}
