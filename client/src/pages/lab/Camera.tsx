import { useEffect, useRef, useState } from "react";
import { X, RefreshCw, Layers, Eye, EyeOff } from "lucide-react";
import { DEFAULT_PARAMS, LOOKS, bakeLut, pickLook, type LabParams } from "@/lib/lab/pipeline";
import { SectionChips, looksFor, type LookFilter } from "./SectionChips";
import { LabRenderer } from "@/lib/lab/renderer";
import { onEachFrame } from "@/lib/lab/video";
import { isNativeCamera } from "@/lib/native/camera";
import { NativeCameraView } from "./NativeCamera";
import { arrange, builtinParams, lookKey, useLookImageThumbs, useLookPrefs } from "@/lib/lab/looklib";

/**
 * Lab camera. The viewfinder can show the chosen stock live, or stay clean so
 * you see the look after the shot, the way film works. Merge mode averages a
 * burst of frames into one still for cleaner shadows (the browser's version of
 * multi-exposure capture). Shots are saved as untouched originals with the look
 * attached, so they stay fully editable.
 */
type CameraProps = { onCapture: (blob: Blob, params: LabParams) => void; onClose: () => void };

/** Inside the iPhone app the native RAW camera is used; in a browser, the web camera. */
export function CameraView(props: CameraProps) {
  return isNativeCamera() ? <NativeCameraView {...props} /> : <WebCameraView {...props} />;
}

function WebCameraView({ onCapture, onClose }: CameraProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const rendererRef = useRef<LabRenderer | null>(null);
  const [facing, setFacing] = useState<"environment" | "user">("environment");
  const [look, setLook] = useState(DEFAULT_PARAMS.look);
  const [section, setSection] = useState<LookFilter>("All");
  // Hidden looks stay out of the viewfinder strip, favourites first; each shows a photo through the look
  const lookPrefs = useLookPrefs();
  const strip = arrange(looksFor(section), l => lookKey.builtin(l.id), lookPrefs);
  const stripThumbs = useLookImageThumbs(strip.map(l => ({ key: lookKey.builtin(l.id), params: builtinParams(l.id, {}) })));
  const [liveLook, setLiveLook] = useState(true);
  const [merge, setMerge] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  // Texture the chosen look is designed with, shown live in the viewfinder
  const texRef = useRef({ grain: 0, halation: 0 });
  const tex = LOOKS.find(l => l.id === look)?.texture;
  texRef.current = liveLook && tex ? { grain: tex.grain, halation: tex.halation } : { grain: 0, halation: 0 };
  const [error, setError] = useState<string | null>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [flash, setFlash] = useState(false);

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
        const v = document.createElement("video");
        v.srcObject = stream; v.muted = true; v.playsInline = true;
        await v.play();
        videoRef.current = v;
        if (!rendererRef.current) rendererRef.current = new LabRenderer(canvasRef.current!);
        setSize({ w: v.videoWidth, h: v.videoHeight });
        stop = onEachFrame(v, () => {
          const r = rendererRef.current; if (!r || v.readyState < 2) return;
          r.setImage(v, v.videoWidth, v.videoHeight);
          const el = canvasRef.current!; const dpr = Math.min(window.devicePixelRatio || 1, 2);
          r.render({ grain: texRef.current.grain, grainSize: 1, halation: texRef.current.halation, halationRadius: 0.5, crop: [0, 0, 1, 1], device: null, seed: Math.random() },
            Math.round(el.clientWidth * dpr), Math.round(el.clientHeight * dpr));
        });
        setError(null);
      } catch (e) {
        const name = (e as DOMException).name;
        setError(name === "NotAllowedError"
          ? "Camera access was blocked. Allow the camera for this site in your browser settings, then try again."
          : (e as Error).message || "The camera couldn't start.");
      }
    })();
    return () => { alive = false; stop(); stream?.getTracks().forEach(t => t.stop()); videoRef.current = null; };
  }, [facing]);

  // Live look in the viewfinder (or neutral, for "see it after")
  useEffect(() => {
    rendererRef.current?.setLut(bakeLut({ ...DEFAULT_PARAMS, look: liveLook ? look : "neutral" }, null, 25), 25);
  }, [look, liveLook, size.w]);

  const shoot = async () => {
    const v = videoRef.current; if (!v || busy) return;
    setFlash(true); setTimeout(() => setFlash(false), 120);
    const w = v.videoWidth, h = v.videoHeight;
    const c = document.createElement("canvas"); c.width = w; c.height = h;
    const ctx = c.getContext("2d", { willReadFrequently: true })!;
    try {
      if (merge) {
        // Average a short burst: random sensor noise cancels out, detail stays
        const frames = 6, sum = new Float32Array(w * h * 4);
        setBusy("Merging…");
        for (let k = 0; k < frames; k++) {
          await new Promise(res => requestAnimationFrame(() => setTimeout(res, 34)));
          ctx.drawImage(v, 0, 0, w, h);
          const d = ctx.getImageData(0, 0, w, h).data;
          for (let i = 0; i < d.length; i++) sum[i] += d[i];
        }
        const out = ctx.createImageData(w, h);
        for (let i = 0; i < sum.length; i++) out.data[i] = sum[i] / frames;
        ctx.putImageData(out, 0, 0);
      } else {
        ctx.drawImage(v, 0, 0, w, h);
      }
      const blob = await new Promise<Blob | null>(res => c.toBlob(res, "image/jpeg", 0.95));
      if (!blob) throw new Error("The photo couldn't be saved.");
      onCapture(blob, { ...DEFAULT_PARAMS, ...pickLook(DEFAULT_PARAMS, look) });
    } catch (e) { setError((e as Error).message); }
    finally { setBusy(null); }
  };

  return (
    <div className="darkroom fixed inset-0 z-[70] bg-[#0f0f10] text-[#ededee]" style={{ colorScheme: "dark" }}>
      {/* viewfinder, full-bleed */}
      <div className="absolute inset-0 flex items-center justify-center">
        {error
          ? <p className="max-w-sm px-6 text-center text-sm text-white/80" role="alert">{error}</p>
          : <canvas ref={canvasRef} className="max-h-full max-w-full" style={{ aspectRatio: size.w && size.h ? `${size.w} / ${size.h}` : "3 / 4", width: "100%", objectFit: "contain" }} aria-label="Viewfinder" />}
        {flash && <div className="pointer-events-none absolute inset-0 bg-white/70" />}
      </div>

      {/* top bar */}
      <div className="pointer-events-none absolute inset-x-0 top-0 flex items-center gap-2 px-[max(12px,env(safe-area-inset-left))] pt-[max(12px,env(safe-area-inset-top))]">
        <button type="button" onClick={onClose} aria-label="Close camera" className="glass pointer-events-auto flex h-11 w-11 items-center justify-center rounded-full"><X className="h-5 w-5" /></button>
        <div className="glass pointer-events-auto ml-auto flex items-center gap-1 rounded-full p-1">
          <button type="button" onClick={() => setLiveLook(x => !x)} aria-pressed={liveLook}
            className={`flex min-h-[44px] items-center gap-1.5 rounded-full px-3.5 text-sm transition-colors duration-150 ${liveLook ? "bg-white/15" : "hover:bg-white/10"}`}>
            {liveLook ? <Eye className="h-4 w-4" /> : <EyeOff className="h-4 w-4" />}{liveLook ? "Look live" : "See it after"}
          </button>
          <button type="button" onClick={() => setMerge(x => !x)} aria-pressed={merge}
            className={`flex min-h-[44px] items-center gap-1.5 rounded-full px-3.5 text-sm transition-colors duration-150 ${merge ? "bg-white text-black" : "hover:bg-white/10"}`}>
            <Layers className="h-4 w-4" /> Merge
          </button>
        </div>
      </div>

      {/* bottom controls */}
      <div className="absolute inset-x-0 bottom-0 flex flex-col gap-2 px-[max(12px,env(safe-area-inset-left))] pb-[max(16px,env(safe-area-inset-bottom))]">
        {busy && <span className="glass self-center rounded-full px-3 py-1 text-xs">{busy}</span>}
        <div className="glass flex flex-col gap-2 rounded-[16px] p-2">
          <SectionChips value={section} onChange={setSection} dark />
          <div className="-mx-1 flex gap-1.5 overflow-x-auto px-1">
            {strip.map(l => (
              <button key={l.id} type="button" onClick={() => setLook(l.id)} aria-pressed={look === l.id}
                className={`flex min-h-[44px] shrink-0 items-center gap-2 rounded-full py-1 pl-1 pr-3.5 text-sm transition-colors duration-150 ${look === l.id ? "bg-white text-black" : "text-white/85 hover:bg-white/10"}`}>
                {stripThumbs[lookKey.builtin(l.id)]
                  ? <img src={stripThumbs[lookKey.builtin(l.id)]} alt="" className="h-8 w-8 rounded-full object-cover" draggable={false} />
                  : <span className="h-8 w-8 rounded-full bg-white/15" aria-hidden />}
                {l.name}
              </button>
            ))}
          </div>
        </div>
        <div className="flex items-center justify-around px-6 pt-1">
          <span className="w-11" />
          <button type="button" onClick={shoot} disabled={!!busy || !!error} aria-label="Take photo" data-testid="lab-shutter"
            className="h-[72px] w-[72px] rounded-full border-4 border-white bg-white/90 shadow-[0_2px_16px_rgba(0,0,0,.4)] transition-transform duration-150 active:scale-95 disabled:opacity-40" />
          <button type="button" onClick={() => setFacing(f => (f === "environment" ? "user" : "environment"))} aria-label="Switch camera"
            className="glass flex h-11 w-11 items-center justify-center rounded-full"><RefreshCw className="h-5 w-5" /></button>
        </div>
      </div>
    </div>
  );
}
