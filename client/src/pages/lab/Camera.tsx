import { useCallback, useEffect, useRef, useState } from "react";
import { X, RefreshCw, Layers, Eye, EyeOff, ChevronLeft, ChevronRight, Film, Music, Shuffle, Volume2, VolumeX } from "lucide-react";
import { cue } from "@/lib/sound";
import { SoundButton } from "./SoundSettings";
import { DEFAULT_PARAMS, LOOKS, bakeHeadLut, bakeLut, identityLut, needsHeadLut, pickLook, type LabParams } from "@/lib/lab/pipeline";
import { bakeLutAsync, ensureFilmTable } from "@/lib/lab/colorworker";
import { FRAME_REJECT, addFrame, alignFrames, finishMerge, levelFactors, lumaPlane, startMerge, type Level } from "@/lib/lab/merge";
import { SectionChips, surpriseStyle, type LookFilter } from "./SectionChips";
import { textureState } from "@/lib/lab/texture";
import { LabRenderer } from "@/lib/lab/renderer";
import { onEachFrame, recorderFormat } from "@/lib/lab/video";
import { makeReel } from "@/lib/lab/reel";
import { download } from "@/lib/lab/looklib";
import { DIARY_ID, dayKey, dayLabel, finishLabRoll, labPrefs, labRollFrom, meterFrame, reelPrefs, rolls, surpriseLook, tick, type LabTime, type MeterReading, type Roll } from "@/lib/lab/shoot";
import { labRolls } from "@/lib/lab/gallery";
import { LabTimePicker } from "./LabTime";
import { TextOptions } from "./ReelOptions";
import type { ReelTextStyle } from "@/lib/lab/reel";
import { ExposureDial, LightMeter, LookDial, ModeSwitch, type ShootMode } from "./ShootDials";
import { isNativeCamera } from "@/lib/native/camera";
import { NativeCameraView } from "./NativeCamera";
import { useCameraLookStrip } from "./cameraLooks";
import { shutter } from "@/lib/motion";
import { FrameCounter } from "@/components/motion/Film";

/** Frames shot this browser session in Photo mode (each shot opens in Develop, so it outlives the camera). */
const sessionFrames = {
  get(): number { try { return Number(sessionStorage.getItem("kinora.frames") || 0); } catch { return 0; } },
  add(): number { const n = sessionFrames.get() + 1; try { sessionStorage.setItem("kinora.frames", String(n)); } catch { /* per view */ } return n; },
};

/**
 * Lab camera. The viewfinder can show the chosen stock live, or stay clean so
 * you see the look after the shot, the way film works. Merge (off by default)
 * lines up a short burst on the first frame, leaves out what moved, and averages
 * the rest into one still for cleaner shadows (see lib/lab/merge). Shots are saved as untouched originals with the look
 * attached, so they stay fully editable.
 */
/** Extra details about a capture: stay in the camera (Roll), which roll it's on, a name. */
export interface CaptureOpts { stay?: boolean; rollId?: string; rollName?: string; name?: string; diaryId?: string; diaryDate?: string }
type CameraProps = {
  onCapture: (blob: Blob, params: LabParams, opts?: CaptureOpts) => void;
  onClose: () => void;
  /** A roll was finished (or ended early): show it as a contact sheet. */
  onRollDone?: (rollId: string) => void;
};

const clipFormat = (): { mime: string } | null => {
  if (typeof MediaRecorder === "undefined") return null;
  for (const mime of ["video/webm;codecs=vp9,opus", "video/webm;codecs=vp9", "video/webm;codecs=vp8,opus", "video/webm", "video/mp4;codecs=avc1.640028,mp4a.40.2", "video/mp4"])
    if (MediaRecorder.isTypeSupported(mime)) return { mime };
  return recorderFormat();
};

/** Inside the iPhone app the native RAW camera is used; in a browser, the web camera. */
export function CameraView(props: CameraProps) {
  return isNativeCamera() ? <NativeCameraView {...props} /> : <WebCameraView {...props} />;
}

/** A plain-language message for each way getUserMedia can fail. */
function cameraError(e: unknown): string {
  switch ((e as DOMException)?.name) {
    case "NotAllowedError": case "PermissionDeniedError":
      return "Camera access was blocked. Allow the camera for this site in your browser settings, then try again.";
    case "NotFoundError": case "DevicesNotFoundError":
      return "No camera found. Connect one, or open Kinora on your phone.";
    case "OverconstrainedError": case "ConstraintNotSatisfiedError":
      return "This camera can't shoot in the mode Kinora asked for. Try the other camera, or open Kinora on your phone.";
    case "NotReadableError": case "TrackStartError":
      return "The camera is busy in another app or tab. Close it there, then try again.";
    case "AbortError":
      return "The camera stopped before it started. Try again.";
    case "SecurityError":
      return "This page isn't allowed to use the camera. Open Kinora directly (not inside another site) over https.";
    case "TypeError":
      return "This browser can't use the camera here. Open Kinora over https in Safari or Chrome.";
    default:
      return (e as Error)?.message || "The camera couldn't start.";
  }
}

function WebCameraView({ onCapture, onClose, onRollDone }: CameraProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rendererRef = useRef<LabRenderer | null>(null);
  const [facing, setFacing] = useState<"environment" | "user">("environment");
  const [look, setLook] = useState(DEFAULT_PARAMS.look);
  const [section, setSection] = useState<LookFilter>("For you");
  // Hidden looks stay out of the viewfinder dial, favourites first; each shows a photo through the look
  const { strip, thumbFor } = useCameraLookStrip(section);
  const [liveLook, setLiveLook] = useState(true);
  // Off by default: a burst needs a still hand (or a surface) even lined up
  const [merge, setMerge] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [mode, setMode] = useState<ShootMode>(() => (rolls.current() ? "roll" : "photo"));
  const [ev, setEv] = useState(0);
  const [roll, setRoll] = useState<Roll | null>(() => rolls.current());
  const [meter, setMeter] = useState<MeterReading | null>(null);
  const meterPoint = useRef<[number, number] | null>(null);

  // In Roll mode the roll decides the look, and "see it after" keeps the viewfinder neutral
  const shotLook = mode === "roll" && roll ? roll.look : look;
  const showLook = mode === "roll" && roll ? !roll.seeAfter : liveLook;
  const shotParams = (): LabParams => ({ ...DEFAULT_PARAMS, ...pickLook(DEFAULT_PARAMS, shotLook), exposure: ev });

  // Texture the chosen look is designed with, shown live in the viewfinder
  const texRef = useRef(textureState({}, { off: true }));
  // Bodies and digital looks bring their whole camera (lens, filter, flash, frame) to the viewfinder too
  const picked = LOOKS.find(l => l.id === shotLook);
  const tex = picked?.texture || picked?.preset ? { ...(picked?.texture ?? {}), ...(picked?.preset ?? {}) } : undefined;
  texRef.current = textureState({ ...(tex ?? {}), look: shotLook }, { off: !showLook || !tex });
  const [error, setError] = useState<string | null>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [flash, setFlash] = useState(false);
  const shutterRef = useRef<HTMLSpanElement>(null);
  const [frameNo, setFrameNo] = useState(sessionFrames.get);

  // Free the viewfinder's GPU context when the camera closes (a new one is made each time it opens)
  useEffect(() => () => {
    rendererRef.current?.gl.getExtension("WEBGL_lose_context")?.loseContext();
    rendererRef.current = null;
  }, []);

  // Start (or switch) the camera
  useEffect(() => {
    let stream: MediaStream | null = null, stop = () => {}, alive = true;
    (async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw new Error("This browser can't use the camera. Try Safari on iPhone or Chrome on Android.");
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: facing, width: { ideal: 3840 }, height: { ideal: 2160 } }, audio: false,
        });
        if (!alive) { stream.getTracks().forEach(t => t.stop()); return; }
        streamRef.current = stream;
        const v = document.createElement("video");
        v.srcObject = stream; v.muted = true; v.playsInline = true;
        await v.play();
        videoRef.current = v;
        if (!rendererRef.current) rendererRef.current = new LabRenderer(canvasRef.current!);
        setSize({ w: v.videoWidth, h: v.videoHeight });
        stop = onEachFrame(v, () => {
          const r = rendererRef.current, el = canvasRef.current; if (!r || !el || v.readyState < 2) return;
          r.setImage(v, v.videoWidth, v.videoHeight);
          const dpr = Math.min(window.devicePixelRatio || 1, 2);
          r.render({ ...texRef.current, fast: true, crop: [0, 0, 1, 1], device: null, seed: Math.random() * 1000, clipSeed: 0 },
            Math.round(el.clientWidth * dpr), Math.round(el.clientHeight * dpr));
        });
        setError(null);
      } catch (e) {
        setError(cameraError(e));
      }
    })();
    return () => { alive = false; stop(); stream?.getTracks().forEach(t => t.stop()); videoRef.current = null; streamRef.current = null; };
  }, [facing]);

  // Live look (with exposure compensation) in the viewfinder, or neutral for "see it after"
  // Baked LUTs are kept for the session, so turning the EV dial or going back to a look is instant
  const lutCache = useRef(new Map<string, { lut: Float32Array; head: { data: Float32Array; size: number } | null }>());
  useEffect(() => {
    const look = showLook ? shotLook : "neutral", wantHead = !!(showLook && tex && needsHeadLut(tex));
    const key = `${look}|${ev}|${wantHead}`, cache = lutCache.current;
    const hit = cache.get(key);
    if (hit) { rendererRef.current?.setLut(hit.lut, 25, hit.head); return; }
    // Nothing on screen yet: the plain picture until the look lands (an empty LUT draws black)
    if (!cache.size) rendererRef.current?.setLut(identityLut(17), 17, null);
    // Baked in the colour worker: swiping the look dial never stalls the viewfinder.
    // The previous look stays up until the new one lands.
    const p = { ...DEFAULT_PARAMS, ...pickLook(DEFAULT_PARAMS, look), exposure: ev };
    let alive = true;
    // a look with a strong leak needs the headroom LUT, or the leak clips to a hard shoulder
    bakeLutAsync(p, null, 25, { head: wantHead, slot: "camera" }).then(res => {
      const v = { lut: res.lut, head: res.head ? { data: res.head, size: 25 } : null };
      cache.set(key, v);
      if (cache.size > 24) cache.delete(cache.keys().next().value!);
      if (alive) rendererRef.current?.setLut(v.lut, 25, v.head);
    }, () => { /* a newer look replaced it */ });
    return () => { alive = false; };
  }, [shotLook, showLook, ev, size.w]); // eslint-disable-line react-hooks/exhaustive-deps

  // Light meter: an averaging read of a small copy of the live frame, a few times a second
  useEffect(() => {
    const c = document.createElement("canvas"); c.width = 64; c.height = 36;
    const ctx = c.getContext("2d", { willReadFrequently: true })!;
    const id = window.setInterval(() => {
      const v = videoRef.current; if (!v || v.readyState < 2) return;
      ctx.drawImage(v, 0, 0, 64, 36);
      const r = meterFrame(ctx.getImageData(0, 0, 64, 36).data, 64, 36, meterPoint.current);
      const next = { ...r, stops: r.stops + ev };
      // Re-render the camera only when the reading moves (a tenth of a stop)
      setMeter(m => (m && Math.round(m.stops * 10) === Math.round(next.stops * 10) && Math.round(m.clipped * 100) === Math.round(next.clipped * 100) && m.zone === next.zone ? m : next));
    }, 300);
    return () => clearInterval(id);
  }, [ev]);

  const onViewfinderTap = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const b = e.currentTarget.getBoundingClientRect();
    meterPoint.current = [Math.min(1, Math.max(0, (e.clientX - b.left) / b.width)), Math.min(1, Math.max(0, (e.clientY - b.top) / b.height))];
    tick();
  };

  /** Small luma copies of what's on `c` for lining burst frames up (see lib/lab/merge). */
  const mergeLevels = (c: HTMLCanvasElement): Level[] => levelFactors(c.width).map(f => {
    const s = document.createElement("canvas"); s.width = Math.max(1, Math.floor(c.width / f)); s.height = Math.max(1, Math.floor(c.height / f));
    const x = s.getContext("2d", { willReadFrequently: true })!;
    x.imageSmoothingQuality = "high"; x.drawImage(c, 0, 0, s.width, s.height);
    return { plane: lumaPlane(x.getImageData(0, 0, s.width, s.height).data, s.width, s.height), factor: f };
  });

  /** The frame, then (with Merge) the rest of a short burst lined up on it. `captured` runs once the camera can move. */
  const grabStill = async (captured: () => void): Promise<Blob> => {
    const v = videoRef.current!;
    const w = v.videoWidth, h = v.videoHeight;
    const c = document.createElement("canvas"); c.width = w; c.height = h;
    const ctx = c.getContext("2d", { willReadFrequently: true })!;
    ctx.drawImage(v, 0, 0, w, h);
    if (merge && mode === "photo") {
      // Average a short burst, each frame lined up on the first and anything that
      // moved left out, so noise cancels without smearing a handheld shot
      setBusy("Hold still…");
      const ref = ctx.getImageData(0, 0, w, h), refLv = mergeLevels(c), m = startMerge(ref.data, w, h);
      for (let k = 1; k < 6; k++) {
        await new Promise(res => requestAnimationFrame(() => setTimeout(res, 34)));
        ctx.drawImage(v, 0, 0, w, h);
        const cur = ctx.getImageData(0, 0, w, h).data;
        const s = alignFrames(refLv, mergeLevels(c), ref.data, cur, w, h);
        if (s.err <= FRAME_REJECT) addFrame(m, ref.data, cur, w, h, s.dx, s.dy);
      }
      captured();
      setBusy("Merging…");
      await new Promise(res => setTimeout(res, 0)); // let the label paint
      finishMerge(m, ref.data);
      ctx.putImageData(ref, 0, 0);
    } else captured();
    const blob = await new Promise<Blob | null>(res => c.toBlob(res, "image/jpeg", 0.95));
    if (!blob) throw new Error("The photo couldn't be saved.");
    return blob;
  };

  const shooting = useRef(false);
  const shoot = async () => {
    const v = videoRef.current; if (!v || busy || shooting.current) return;
    // A second tap while this frame is saving would reuse the same roll count (two "· 05" frames)
    shooting.current = true;
    // Blades close and open, then the flash; the transport advances once the frame is safe.
    // With Merge the shutter sounds when the burst is in, not at the tap, so nobody moves too soon.
    const fire = () => { cue("shutter"); shutter(shutterRef.current); setFlash(true); setTimeout(() => setFlash(false), 120); };
    try {
      const blob = await grabStill(fire);
      if (mode === "roll" && roll) {
        const n = roll.count + 1;
        const next = { ...roll, count: n };
        onCapture(blob, shotParams(), { stay: true, rollId: roll.id, rollName: roll.name, name: `${roll.name} · ${String(n).padStart(2, "0")}` });
        if (n >= roll.size) {
          // the last frame: the roll goes to the lab (or straight to the contact sheet)
          await labRolls.put(finishLabRoll(labRollFrom(next), Date.now()));
          rolls.save(null); setRoll(null); cue("rewind"); onRollDone?.(roll.id);
        } else { rolls.save(next); setRoll(next); labRolls.put(labRollFrom(next)); cue("advance"); }
      } else {
        setFrameNo(sessionFrames.add());
        onCapture(blob, shotParams());
        cue("advance");
      }
    } catch (e) { setError((e as Error).message); }
    finally { setBusy(null); shooting.current = false; }
  };

  // ---------------------------------------------------------------- roll
  const [rollSize, setRollSize] = useState<24 | 36>(36);
  const [rollSeeAfter, setRollSeeAfter] = useState(false);
  const [rollLab, setRollLabState] = useState<LabTime>(labPrefs.get);
  const setRollLab = (t: LabTime) => { setRollLabState(t); labPrefs.set(t); };
  const startRoll = (surprise: boolean) => {
    const id = surprise ? surpriseLook(strip.map(l => l.id)) : look;
    const name = LOOKS.find(l => l.id === id)?.name ?? "Roll";
    const r = rolls.start(id, name, rollSize, rollSeeAfter, surprise, rollLab);
    labRolls.put(labRollFrom(r));
    setRoll(r); tick(true);
  };
  const finishRoll = async () => {
    if (!roll) return;
    rolls.save(null); const id = roll.id; setRoll(null);
    if (roll.count > 0) { await labRolls.put(finishLabRoll(labRollFrom(roll), Date.now())); cue("rewind"); onRollDone?.(id); }
    else labRolls.remove(id);
  };

  // ---------------------------------------------------------------- reel
  type Clip = { id: string; blob: Blob; thumb: string; dur: number; day: string; vol: number; caption: string };
  const [clips, setClips] = useState<Clip[]>([]);
  const [recording, setRecording] = useState(false);
  const recRef = useRef<{ rec: MediaRecorder; started: number; timer: number; max: number; stopping?: boolean; dur?: number } | null>(null);
  const audioRef = useRef<MediaStream | null>(null);
  const [aspect, setAspect] = useState<"9:16" | "source">("9:16");
  const [crossfade, setCrossfade] = useState(true);
  const [music, setMusic] = useState<File | null>(null);
  const [reel, setReel] = useState<{ blob: Blob; duration: number; params: LabParams; notice?: string } | null>(null);
  // Clip length preset: recording stops on its own, so there's nothing to trim later
  const [clipLen, setClipLenState] = useState(reelPrefs.length);
  const setClipLen = (n: 1 | 2 | 3 | 4) => { setClipLenState(n); reelPrefs.setLength(n); tick(); };
  // Diary: each clip goes straight into the one-clip-a-day diary
  const [diary, setDiaryState] = useState(reelPrefs.diary);
  const diaryRef = useRef(diary); diaryRef.current = diary;
  const setDiary = (on: boolean) => { setDiaryState(on); reelPrefs.setDiary(on); };
  const [diaryNote, setDiaryNote] = useState<string | null>(null);
  const [sel, setSel] = useState<string | null>(null);
  const [montage, setMontage] = useState(false);
  const [dates, setDates] = useState(false);
  const [title, setTitle] = useState("");
  const [textStyle, setTextStyle] = useState<ReelTextStyle>("grotesk");
  const [textShadow, setTextShadow] = useState(true);
  const updateClip = (id: string, patch: Partial<Clip>) => setClips(cs => cs.map(c => (c.id === id ? { ...c, ...patch } : c)));

  // The clips' own sound: ask for the microphone once, only in Reel mode
  useEffect(() => {
    if (mode !== "reel" || audioRef.current) return;
    navigator.mediaDevices?.getUserMedia({ audio: true }).then(s => { audioRef.current = s; }).catch(() => { /* silent clips */ });
  }, [mode]);
  useEffect(() => () => { audioRef.current?.getTracks().forEach(t => t.stop()); }, []);

  // When a clip stops itself, a tap made before that moment (but handled after it) meant "stop", not "record another"
  const autoStoppedAt = useRef(0);
  const stopClip = useCallback((auto = false) => {
    const r = recRef.current; if (!r || r.stopping) return;
    if (auto) autoStoppedAt.current = performance.now();
    const elapsed = performance.now() - r.started;
    // Clips are at least a second long
    if (elapsed < 1000) { window.setTimeout(() => stopClip(), 1000 - elapsed); return; }
    clearTimeout(r.timer);
    // Stop now: the length is what was asked for, and the next tap starts a new clip even
    // while the recorder is still flushing this one
    r.stopping = true; r.dur = Math.min(r.max, elapsed / 1000);
    if (r.rec.state !== "inactive") r.rec.stop();
    recRef.current = null;
    setRecording(false);
  }, []);

  const startClip = () => {
    const stream = streamRef.current, v = videoRef.current;
    // Clips are recorded in a format WebCodecs can decode back for the reel: VP9/VP8 WebM where the
    // browser records it (Chrome, Edge, Firefox), otherwise MP4 (Safari, which decodes H.264 itself)
    const fmt = clipFormat();
    if (!stream || !v || !fmt) { setError("This browser can't record clips. Try Chrome, Edge or Safari 17+."); return; }
    if (clips.length >= 15) return;
    const tracks = [...stream.getVideoTracks(), ...(audioRef.current?.getAudioTracks() ?? [])];
    const rec = new MediaRecorder(new MediaStream(tracks), { mimeType: fmt.mime, videoBitsPerSecond: 10_000_000 });
    const chunks: Blob[] = [];
    // A thumbnail of the clip's first frame
    const c = document.createElement("canvas"); c.width = 96; c.height = Math.round(96 * v.videoHeight / Math.max(1, v.videoWidth));
    c.getContext("2d")!.drawImage(v, 0, 0, c.width, c.height);
    const thumb = c.toDataURL("image/jpeg", 0.7);
    const started = performance.now();
    const max = clipLen;
    const entry: { rec: MediaRecorder; started: number; timer: number; max: number; stopping?: boolean; dur?: number } = { rec, started, timer: 0, max };
    rec.ondataavailable = e => e.data.size && chunks.push(e.data);
    rec.onstop = () => {
      const type = (chunks[0]?.type || fmt.mime).split(";")[0];
      const blob = new Blob(chunks, { type });
      const dur = entry.dur ?? Math.min(max, (performance.now() - started) / 1000);
      const day = dayKey(new Date());
      if (diaryRef.current) {
        // straight into the diary; a second clip today replaces the first
        onCapture(blob, shotParams(), { stay: true, name: `Diary · ${dayLabel(day)}`, diaryId: DIARY_ID, diaryDate: day });
        setDiaryNote(`Saved as ${dayLabel(day)} in your clip diary.`);
        return;
      }
      setClips(cs => [...cs, { id: `${Date.now()}-${cs.length}`, blob, thumb, dur, day, vol: 1, caption: "" }]);
    };
    rec.start(200);
    entry.timer = window.setTimeout(() => stopClip(true), max * 1000); // clips stop on their own at the preset length
    recRef.current = entry;
    setRecording(true); setDiaryNote(null); tick(true);
  };

  const moveClip = (i: number, d: number) => setClips(cs => {
    const j = i + d; if (j < 0 || j >= cs.length) return cs;
    const n = [...cs]; [n[i], n[j]] = [n[j], n[i]]; return n;
  });

  const reelOpts = () => ({
    clips: clips.map(c => c.blob), lengths: clips.map(c => c.dur), volumes: clips.map(c => c.vol), aspect, crossfade: crossfade ? 6 : 0, music,
    montage, title: title.trim() || undefined, textStyle, textShadow,
    texts: clips.map(c => ({ date: dates ? dayLabel(c.day) : undefined, caption: c.caption.trim() || undefined })),
  });

  const buildReel = async () => {
    if (!clips.length || busy) return;
    const params = shotParams();
    try {
      setBusy("Building reel… 0%");
      // The reel is stored untouched with the look attached (re-gradable in Develop)
      const r = await makeReel({ ...reelOpts(), onProgress: f => setBusy(`Building reel… ${Math.round(f * 100)}%`) });
      const name = `Reel ${new Date().toLocaleTimeString()}`;
      onCapture(r.blob, params, { stay: true, name });
      setReel({ blob: r.blob, duration: r.duration, params, notice: r.notice });
    } catch (e) { setError((e as Error).message || "The reel couldn't be built."); }
    finally { setBusy(null); }
  };

  const downloadGraded = async () => {
    if (!reel || busy) return;
    try {
      setBusy("Grading reel… 0%");
      await ensureFilmTable(reel.params);
      const r = await makeReel({
        // straight from the clips, so the picture is encoded once and the text isn't tinted by the look
        ...reelOpts(),
        lut: bakeLut(reel.params, null, 33), lutSize: 33, headLut: tex && needsHeadLut(tex) ? bakeHeadLut(reel.params, null, 33) : null,
        state: { ...textureState({ ...(tex ?? {}), look: shotLook }, { video: true, off: !tex }), seed: 1 },
        onProgress: f => setBusy(`Grading reel… ${Math.round(f * 100)}%`),
      });
      const file = new File([r.blob], `kinora_reel.${r.ext}`, { type: r.blob.type });
      if (navigator.canShare?.({ files: [file] })) {
        try { await navigator.share({ files: [file], title: "Kinora reel" }); return; } catch { /* fall back to download */ }
      }
      download(r.blob, file.name);
    } catch (e) { setError((e as Error).message || "The reel couldn't be graded."); }
    finally { setBusy(null); }
  };

  const changeMode = (m: ShootMode) => { if (recording) return; setMode(m); setReel(null); };
  const dialLooks = strip.map(l => ({ id: l.id, label: l.name, thumb: thumbFor(l.id) }));
  const fmtDur = (s: number) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}`;
  const reelSeconds = clips.reduce((a, c) => a + c.dur, 0) - (crossfade ? Math.max(0, clips.length - 1) * 0.2 : 0) + (montage && clips.length ? 3.2 : 0);

  return (
    <div className="darkroom fixed inset-0 z-[70] bg-[#0f0f10] text-[#ededee]" style={{ colorScheme: "dark" }}>
      {/* viewfinder, full-bleed; tap to meter a point */}
      <div className="absolute inset-0 flex items-center justify-center">
        {error
          ? <p className="max-w-sm px-6 text-center text-sm text-white/80" role="alert">{error}</p>
          : <canvas ref={canvasRef} onClick={onViewfinderTap} className="max-h-full max-w-full" style={{ aspectRatio: size.w && size.h ? `${size.w} / ${size.h}` : "3 / 4", width: "100%", objectFit: "contain" }} aria-label="Viewfinder: tap to meter a point" />}
        <span ref={shutterRef} className="k-shutter" aria-hidden />
        {flash && <div className="pointer-events-none absolute inset-0 bg-white/55" />}
        {recording && <span className="pointer-events-none absolute left-1/2 top-24 -translate-x-1/2 rounded-full bg-red-600/90 px-3 py-1 text-xs" role="status">● Recording clip</span>}
      </div>

      {/* top bar */}
      <div className="pointer-events-none absolute inset-x-0 top-0 flex flex-col gap-1.5 px-[max(12px,env(safe-area-inset-left))] pt-[max(10px,env(safe-area-inset-top))]">
        {/* wraps on narrow phones (photo mode needs ~440 px in one row), so nothing is squashed or pushed off-screen */}
        <div className="relative z-30 flex flex-wrap items-center gap-1.5">
          <button type="button" onClick={onClose} aria-label="Close camera" className="glass pointer-events-auto flex h-9 min-h-0 w-9 shrink-0 items-center justify-center rounded-full"><X className="h-4 w-4" /></button>
          <div className="pointer-events-auto"><ModeSwitch value={mode} onChange={changeMode} disabled={recording} /></div>
          <div className="glass pointer-events-auto ml-auto flex items-center gap-0.5 rounded-full p-0.5">
            {mode !== "roll" && (
              <button type="button" onClick={() => setLiveLook(x => !x)} aria-pressed={liveLook} aria-label={liveLook ? "Look live in the viewfinder" : "See the look after the shot"} title={liveLook ? "Look live" : "See it after"}
                className={`flex min-h-[32px] min-w-[32px] items-center justify-center gap-1.5 rounded-full px-2 text-[12px] transition-colors duration-150 ${liveLook ? "bg-white/15" : "hover:bg-white/10"}`}>
                {liveLook ? <Eye className="h-4 w-4" /> : <EyeOff className="h-4 w-4" />}<span className="hidden sm:inline">{liveLook ? "Look live" : "See it after"}</span>
              </button>
            )}
            {mode === "photo" && (
              <button type="button" onClick={() => setMerge(x => !x)} aria-pressed={merge} aria-label="Merge: blend a burst into one cleaner frame" title="Merge"
                className={`flex min-h-[32px] min-w-[32px] items-center justify-center gap-1 rounded-full px-2 text-[12px] transition-colors duration-150 ${merge ? "bg-white text-black" : "hover:bg-white/10"}`}>
                <Layers className="h-4 w-4" /><span className="hidden sm:inline">Merge</span>
              </button>
            )}
            <SoundButton />
          </div>
        </div>
        <div className="pointer-events-auto self-start"><LightMeter reading={meter} /></div>
        {mode === "roll" && roll && (
          <div className="glass pointer-events-auto flex h-8 items-center gap-1.5 self-start rounded-full pl-2.5 pr-0.5 text-[12px]" data-testid="roll-counter">
            <Film className="h-3.5 w-3.5" /><span className="font-mono tabular-nums">{String(roll.count).padStart(2, "0")}/{roll.size}</span>
            <span className="max-w-[150px] truncate text-white/70">{roll.labTime && roll.labTime !== "now" ? `Lab: ${roll.labTime === "1h" ? "1 hour" : "overnight"}` : roll.seeAfter ? "Look hidden until developed" : roll.name}</span>
            <button type="button" onClick={finishRoll} className="min-h-[28px] rounded-full bg-white/10 px-2.5 text-[11px] hover:bg-white/20" data-testid="roll-finish">{roll.count ? "Develop roll" : "Cancel roll"}</button>
          </div>
        )}
      </div>

      {/* bottom controls */}
      <div className="absolute inset-x-0 bottom-0 flex max-h-[calc(100%-96px)] flex-col gap-1.5 px-[max(10px,env(safe-area-inset-left))] pb-[max(14px,env(safe-area-inset-bottom))]">
        {busy && <span className="glass self-center rounded-full px-3 py-1 text-xs" role="status">{busy}</span>}
        {/* the panels scroll when they outgrow the screen, so the top bar and the shutter stay in reach */}
        <div className="no-scrollbar flex min-h-0 flex-col gap-1.5 overflow-y-auto overscroll-contain">

        {mode === "roll" && !roll ? (
          <div className="glass flex flex-col gap-2 rounded-[14px] p-2" data-testid="roll-setup">
            <p className="px-1 text-[11px] leading-snug text-white/65">Load a roll: every frame develops with one look, like film.</p>
            <div className="flex flex-wrap items-center gap-1.5">
              <div className="flex rounded-full bg-white/10 p-0.5" role="radiogroup" aria-label="Exposures">
                {([24, 36] as const).map(n => (
                  <button key={n} type="button" role="radio" aria-checked={rollSize === n} onClick={() => setRollSize(n)}
                    className={`min-h-[30px] rounded-full px-3 text-[12px] ${rollSize === n ? "bg-white text-black" : "text-white/80"}`}>{n} exp.</button>
                ))}
              </div>
              <label className="flex min-h-[30px] items-center gap-1.5 px-1 text-[12px] text-white/85">
                <input type="checkbox" checked={rollSeeAfter} onChange={e => setRollSeeAfter(e.target.checked)} className="h-4 w-4 accent-white" /> See it after
              </label>
            </div>
            <LabTimePicker value={rollLab} onChange={setRollLab} />
            <SectionChips value={section} onChange={setSection} dark />
            <LookDial looks={dialLooks} value={look} onChange={setLook} />
            <div className="flex gap-1.5">
              <button type="button" onClick={() => startRoll(false)} data-testid="roll-start"
                className="min-h-[38px] min-w-0 flex-1 truncate rounded-full bg-white px-4 text-[13px] font-medium text-black">Load {LOOKS.find(l => l.id === look)?.name ?? "roll"}</button>
              <button type="button" onClick={() => startRoll(true)} data-testid="roll-surprise"
                className="flex min-h-[38px] shrink-0 items-center gap-1.5 rounded-full border border-white/25 px-3.5 text-[12px]"><Shuffle className="h-3.5 w-3.5" /> Surprise me</button>
            </div>
          </div>
        ) : (
          <div className="glass flex flex-col gap-1 rounded-[14px] px-1.5 pb-1 pt-1.5">
            {!(mode === "roll" && roll) && <SectionChips value={section} onChange={setSection} dark onSurprise={() => setLook(surpriseStyle(section))} />}
            {!(mode === "roll" && roll) && <LookDial looks={dialLooks} value={look} onChange={setLook} />}
            <ExposureDial value={ev} onChange={setEv} />
          </div>
        )}

        {mode === "reel" && (
          <div className="glass flex flex-col gap-1.5 rounded-[14px] p-1.5" data-testid="reel-panel">
            {reel ? (
              <div className="flex flex-wrap items-center gap-2 p-1">
                <span className="text-[12px]" data-testid="reel-ready">Reel ready · {fmtDur(reel.duration)} · saved to Develop</span>
                {reel.notice && <span className="w-full text-[11px] text-white/65">{reel.notice}</span>}
                <button type="button" onClick={downloadGraded} className="min-h-[34px] rounded-full bg-white px-3.5 text-[12px] font-medium text-black" data-testid="reel-download">Download graded</button>
                <button type="button" onClick={() => { setReel(null); setClips([]); setSel(null); }} className="min-h-[34px] rounded-full border border-white/25 px-3.5 text-[12px]">New reel</button>
              </div>
            ) : (
              <>
                <div className="flex flex-wrap items-center gap-1.5">
                  <div className="flex rounded-full bg-white/10 p-0.5" role="radiogroup" aria-label="Clip length">
                    {([1, 2, 3, 4] as const).map(n => (
                      <button key={n} type="button" role="radio" aria-checked={clipLen === n} onClick={() => setClipLen(n)} disabled={recording} data-testid={`clip-len-${n}`}
                        className={`min-h-[30px] min-w-[36px] rounded-full px-2 font-mono text-[12px] ${clipLen === n ? "bg-white text-black" : "text-white/80 hover:bg-white/10"}`}>{n}s</button>
                    ))}
                  </div>
                  <label className="flex min-h-[30px] items-center gap-1.5 px-1 text-[12px] text-white/85"><input type="checkbox" checked={diary} onChange={e => setDiary(e.target.checked)} disabled={recording} className="h-4 w-4 accent-white" data-testid="reel-diary" /> Diary: one clip a day</label>
                </div>
                {diary && <p className="px-1 text-[10.5px] leading-snug text-white/60" role="status" data-testid="diary-note">{diaryNote ?? "Each clip goes into your clip diary; recording again today replaces today's. Make a film of any stretch of days from Develop."}</p>}
                <div className="flex items-center gap-1.5 overflow-x-auto" aria-label="Clips">
                  {clips.length === 0 && !diary && <span className="px-1 text-[10.5px] text-white/55">Tap record for a {clipLen}-second clip. Up to 15.</span>}
                  {clips.map((c, i) => (
                    <div key={c.id} className="relative flex shrink-0 flex-col items-center gap-0.5" data-testid="reel-clip">
                      <button type="button" onClick={() => setSel(sel === c.id ? null : c.id)} aria-pressed={sel === c.id} aria-label={`Clip ${i + 1}: sound and caption`} data-testid="reel-clip-select"
                        className={`relative rounded-[7px] ${sel === c.id ? "ring-2 ring-amber-300" : ""}`}>
                        <img src={c.thumb} alt="" className="h-12 rounded-[6px] object-cover" />
                        {c.vol === 0 && <VolumeX className="absolute right-0.5 top-0.5 h-3.5 w-3.5 text-white drop-shadow" aria-hidden />}
                        {c.caption && <span className="absolute bottom-0.5 left-0.5 rounded bg-black/60 px-1 text-[9px]" aria-hidden>Aa</span>}
                      </button>
                      <span className="font-mono text-[10px] text-white/70">{c.dur.toFixed(1)}s</span>
                      <div className="flex">
                        <button type="button" aria-label={`Move clip ${i + 1} earlier`} onClick={() => moveClip(i, -1)} className="flex h-8 w-8 items-center justify-center rounded-full hover:bg-white/10"><ChevronLeft className="h-4 w-4" /></button>
                        <button type="button" aria-label={`Delete clip ${i + 1}`} onClick={() => setClips(cs => cs.filter(x => x.id !== c.id))} className="flex h-8 w-8 items-center justify-center rounded-full hover:bg-white/10"><X className="h-4 w-4" /></button>
                        <button type="button" aria-label={`Move clip ${i + 1} later`} onClick={() => moveClip(i, 1)} className="flex h-8 w-8 items-center justify-center rounded-full hover:bg-white/10"><ChevronRight className="h-4 w-4" /></button>
                      </div>
                    </div>
                  ))}
                </div>
                {(() => {
                  const i = clips.findIndex(c => c.id === sel); const c = clips[i];
                  if (!c) return null;
                  return (
                    <div className="flex flex-wrap items-center gap-1.5 rounded-[10px] bg-white/[0.06] p-1.5" data-testid="clip-detail">
                      <span className="text-[11px] text-white/65">Clip {i + 1}</span>
                      <button type="button" onClick={() => updateClip(c.id, { vol: c.vol ? 0 : 1 })} aria-label={c.vol ? `Mute clip ${i + 1}` : `Unmute clip ${i + 1}`}
                        className="flex h-8 min-h-0 w-8 items-center justify-center rounded-full hover:bg-white/10">{c.vol ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}</button>
                      <input type="range" min={0} max={100} step={5} value={Math.round(c.vol * 100)} onChange={e => updateClip(c.id, { vol: Number(e.target.value) / 100 })}
                        aria-label={`Clip ${i + 1} sound`} className="h-8 w-24 accent-white" data-testid="clip-volume" />
                      <span className="w-9 font-mono text-xs tabular-nums text-white/70">{Math.round(c.vol * 100)}%</span>
                      <input type="text" value={c.caption} onChange={e => updateClip(c.id, { caption: e.target.value })} maxLength={60} placeholder="Caption for this clip"
                        aria-label={`Clip ${i + 1} caption`} className="min-h-[34px] min-w-[180px] flex-1 rounded-full bg-white/10 px-3 placeholder:text-white/45" data-testid="clip-caption" />
                    </div>
                  );
                })()}
                {clips.length > 0 && (
                  <details className="rounded-[10px] bg-white/[0.04] px-2 [&_summary]:min-h-[32px]">
                    <summary className="flex cursor-pointer items-center text-[12px] text-white/75" data-testid="film-options">Film options: text, montage</summary>
                    <div className="pb-2">
                      <TextOptions montage={montage} setMontage={setMontage} dates={dates} setDates={setDates} title={title} setTitle={setTitle}
                        style={textStyle} setStyle={setTextStyle} shadow={textShadow} setShadow={setTextShadow} />
                    </div>
                  </details>
                )}
                {clips.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <div className="flex rounded-full bg-white/10 p-0.5" role="radiogroup" aria-label="Reel shape">
                      {([["9:16", "9:16"], ["source", "Original"]] as const).map(([v, l]) => (
                        <button key={v} type="button" role="radio" aria-checked={aspect === v} onClick={() => setAspect(v)}
                          className={`min-h-[30px] rounded-full px-2.5 text-[12px] ${aspect === v ? "bg-white text-black" : "text-white/80"}`}>{l}</button>
                      ))}
                    </div>
                    <label className="flex min-h-[30px] items-center gap-1.5 text-[12px]"><input type="checkbox" checked={crossfade} onChange={e => setCrossfade(e.target.checked)} className="h-4 w-4 accent-white" /> Crossfade</label>
                    <label className="flex min-h-[30px] cursor-pointer items-center gap-1.5 rounded-full border border-white/25 px-2.5 text-[12px]">
                      <Music className="h-3.5 w-3.5" />{music ? music.name.slice(0, 18) : "Add your audio"}
                      <input type="file" accept="audio/*" className="sr-only" onChange={e => setMusic(e.target.files?.[0] ?? null)} data-testid="reel-music" />
                    </label>
                    <button type="button" onClick={buildReel} disabled={!!busy || recording} data-testid="reel-make"
                      className="ml-auto min-h-[34px] rounded-full bg-white px-3.5 text-[12px] font-medium text-black disabled:opacity-40">Make reel · ≈{fmtDur(reelSeconds)}</button>
                  </div>
                )}
              </>
            )}
          </div>
        )}

        </div>
        <div className="flex shrink-0 items-center justify-around px-6 pt-1">
          {mode === "reel"
            ? <span className="w-10" />
            : mode === "roll" && roll
              ? <FrameCounter n={roll.count} total={roll.size} testId="frame-counter" />
              : <FrameCounter n={frameNo} testId="frame-counter" />}
          {mode === "reel"
            ? <button type="button" onClick={e => { if (recording) stopClip(); else if (e.timeStamp >= autoStoppedAt.current) startClip(); }} disabled={!!busy || !!error || (!recording && clips.length >= 15) || !!reel}
                aria-label={recording ? "Stop clip" : "Record clip"} aria-pressed={recording} data-testid="reel-record"
                className="flex h-[66px] w-[66px] items-center justify-center rounded-full border-[3px] border-white transition-transform duration-150 active:scale-95 disabled:opacity-40">
                <span className={recording ? "h-6 w-6 rounded-md bg-red-500" : "h-[52px] w-[52px] rounded-full bg-red-500"} />
              </button>
            : <button type="button" onClick={shoot} disabled={!!busy || !!error || (mode === "roll" && !roll)} aria-label="Take photo" data-testid="lab-shutter"
                className="h-[66px] w-[66px] rounded-full border-[3px] border-white bg-white/90 shadow-[0_2px_16px_rgba(0,0,0,.4)] transition-transform duration-150 active:scale-95 disabled:opacity-40" />}
          <button type="button" onClick={() => setFacing(f => (f === "environment" ? "user" : "environment"))} aria-label="Switch camera" disabled={recording}
            className="glass flex h-10 min-h-0 w-10 items-center justify-center rounded-full"><RefreshCw className="h-4 w-4" /></button>
        </div>
      </div>
    </div>
  );
}
