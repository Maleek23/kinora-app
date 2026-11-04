import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Split } from "./Split";
import { mediaEntry, sized } from "./Picture";
import { LIVE_FRAMES, type LiveFrame } from "../landing-data";
import { BW_PRINT, LiveEngine, PRINT_NEGATIVES, PRINT_STOCKS, isBwFilm, loadBitmap, paramsFor } from "./engine";

type Gauge = "off" | "8" | "16" | "35" | "65";
type Edge = "top" | "right" | "bottom" | "left";
const GAUGES: { id: Gauge; label: string }[] = [{ id: "off", label: "Off" }, { id: "8", label: "8mm" }, { id: "16", label: "16mm" }, { id: "35", label: "35mm" }, { id: "65", label: "65mm" }];
const EDGES: { id: Edge; label: string }[] = [{ id: "top", label: "Top" }, { id: "right", label: "Right" }, { id: "bottom", label: "Bottom" }, { id: "left", label: "Left" }];
type Leak = "none" | "glow" | "burn" | "lip";
const LEAKS: { id: Leak; label: string }[] = [{ id: "none", label: "None" }, { id: "glow", label: "Glow" }, { id: "burn", label: "Edge burn" }, { id: "lip", label: "Canister lip" }];
type Mist = "none" | "mist" | "black" | "glimmer" | "bloom";
const MISTS: { id: Mist; label: string }[] = [{ id: "none", label: "None" }, { id: "mist", label: "Mist" }, { id: "black", label: "Black Mist" }, { id: "glimmer", label: "Glimmer" }, { id: "bloom", label: "Bloom" }];
const PUSH: { v: number; label: string }[] = [{ v: -1, label: "Pull 1" }, { v: 0, label: "Normal" }, { v: 1, label: "Push 1" }, { v: 2, label: "Push 2" }];
const COLOR_PRINTS = PRINT_STOCKS.filter(p => p.id !== BW_PRINT);
const NEG_GROUPS = (["Cinema", "Photo", "Black & White"] as const).map(k => ({ k, list: PRINT_NEGATIVES.filter(n => n.kind === k) }));

function Seg<T extends string | number>({ label, value, options, onChange, testid }: {
  label: string; value: T; options: { id: T; label: string }[]; onChange: (v: T) => void; testid?: string;
}) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const i = options.findIndex(o => o.id === value);
  const move = (d: number) => { const k = (i + d + options.length) % options.length; onChange(options[k].id); refs.current[k]?.focus(); };
  return (
    <div className="kf-field">
      <span className="kf-field-k" id={`kf-${label}`}>{label}</span>
      <div className="kf-seg" role="radiogroup" aria-labelledby={`kf-${label}`}>
        {options.map((o, k) => (
          <button key={String(o.id)} ref={el => { refs.current[k] = el; }} type="button" role="radio" aria-checked={o.id === value}
            tabIndex={o.id === value ? 0 : -1} onClick={() => onChange(o.id)} data-testid={testid ? `${testid}-${o.id}` : undefined}
            onKeyDown={e => { if (e.key === "ArrowRight" || e.key === "ArrowDown") { e.preventDefault(); move(1); } if (e.key === "ArrowLeft" || e.key === "ArrowUp") { e.preventDefault(); move(-1); } }}>
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
}

/**
 * The live darkroom: Kinora's engine running in the page on a 2K frame.
 * Negative, print, development, grain format, halation, edge burn and skin
 * protect all re-render the right side of the split as you change them.
 */
export default function Darkroom() {
  const [frame, setFrame] = useState<LiveFrame>(LIVE_FRAMES[0]);
  const [neg, setNeg] = useState(LIVE_FRAMES[0].neg);
  const [print, setPrint] = useState(LIVE_FRAMES[0].print);
  const [push, setPush] = useState(0);
  const [bleach, setBleach] = useState(false);
  const [gauge, setGauge] = useState<Gauge>("35");
  const [halation, setHalation] = useState(0.35);
  const [edge, setEdge] = useState<Edge>("right");
  const [leak, setLeak] = useState<Leak>("none");
  const [sprocket, setSprocket] = useState(true);
  const [roll, setRoll] = useState(1);
  const [mist, setMist] = useState<Mist>("none");
  const [dir, setDir] = useState(0);
  const [skin, setSkin] = useState(false);
  const [state, setState] = useState<"loading" | "live" | "fallback">("loading");
  const [busy, setBusy] = useState(false);
  const [tick, setTick] = useState(0); // bumps after each finished render (loupe refresh)
  const canvas = useRef<HTMLCanvasElement>(null);
  const before = useRef<HTMLImageElement>(null);
  const engine = useRef<LiveEngine | null>(null);
  const [srcReady, setSrcReady] = useState("");

  // 2K wherever the frame shows wide enough for the loupe to matter; phones develop the 1280 file
  const width = typeof window !== "undefined" && window.innerWidth >= 900 ? 2048 : 1280;
  const srcUrl = sized(`src-${frame.id}`, width);
  const bw = isBwFilm(neg);
  const shownPrint = bw ? BW_PRINT : print;

  // Start the engine
  useEffect(() => {
    try { engine.current = new LiveEngine(canvas.current!); setState("live"); }
    catch (e) { console.warn("Kinora live engine unavailable:", e); setState("fallback"); }
    return () => { engine.current?.dispose(); engine.current = null; };
  }, []);

  // Load the frame into the engine
  useEffect(() => {
    if (state !== "live") return;
    let live = true;
    setBusy(true);
    loadBitmap(srcUrl).then(img => {
      if (!live || !engine.current) return;
      engine.current.setSource(img as HTMLImageElement);
      setSrcReady(srcUrl);
    }).catch(e => { console.warn("Kinora live engine: frame failed:", e); setState("fallback"); });
    return () => { live = false; };
  }, [srcUrl, state]);

  const params = useMemo(() => paramsFor("film-250d", {
    printNeg: neg, printStock: shownPrint, push, bleach: bleach ? 1 : 0,
    grain: gauge === "off" ? 0 : 0.42, gauge: gauge === "off" ? "35" : gauge,
    halation, halationRadius: 0.55,
    leak: leak === "none" ? 0 : leak === "glow" ? 0.7 : 0.9, leakType: leak === "none" ? "glow" : leak, leakEdge: edge,
    leakSize: 0.6, leakPos: 0.45, leakSprocket: sprocket ? 1 : 0, leakSeed: roll * 97,
    mist: mist === "none" ? 0 : 0.55, mistType: mist === "none" ? "black" : mist,
    layerInteraction: dir, skinProtect: skin ? 1 : 0,
  }), [neg, shownPrint, push, bleach, gauge, halation, leak, edge, sprocket, roll, mist, dir, skin]);

  useEffect(() => {
    if (state !== "live" || !engine.current || srcReady !== srcUrl) return;
    setBusy(true);
    const id = requestAnimationFrame(() => {
      try { engine.current?.render(params, () => { setBusy(false); setTick(t => t + 1); }); }
      catch (e) { console.warn("Kinora live engine: render failed:", e); setState("fallback"); }
    });
    return () => cancelAnimationFrame(id);
  }, [params, srcReady, srcUrl, state]);

  const loupe = useCallback(async () => {
    const b = before.current, c = canvas.current;
    if (!b || !c) return null;
    if (state !== "live") {
      const fb = document.querySelector<HTMLImageElement>(".kf-dark-fallback");
      if (!fb) return null;
      return { before: b, after: fb, w: b.naturalWidth, h: b.naturalHeight };
    }
    return { before: b, after: c, w: c.width, h: c.height };
  }, [state]);

  const negName = PRINT_NEGATIVES.find(n => n.id === neg)?.name ?? neg;
  const printName = PRINT_STOCKS.find(p => p.id === shownPrint)?.name ?? shownPrint;
  const process = [PUSH.find(p => p.v === push)!.label, bleach ? "bleach bypass" : ""].filter(Boolean).join(", ");
  const fallbackSrc = sized(`fb-${frame.id}`, 1280);
  const e = mediaEntry(`src-${frame.id}`);

  return (
    <div className="kf-dark" data-state={state}>
      <div className="kf-dark-frames" role="radiogroup" aria-label="Frame">
        {LIVE_FRAMES.map(f => (
          <button key={f.id} type="button" role="radio" aria-checked={f.id === frame.id} className="kf-chip"
            onClick={() => { setFrame(f); }} data-testid={`landing-photo-${f.id}`}>
            <span className="kf-mono" aria-hidden>{f.code}</span>{f.label}
          </button>
        ))}
      </div>

      <Split
        id="kf-darkroom-split"
        ratio={e ? e.w / e.h : 4096 / 1714}
        phoneRatio={4 / 3}
        focus={frame.focus}
        beforeLabel="As shot"
        afterLabel={state === "fallback" ? "Kinora" : negName}
        label={`${frame.alt}. Left: the frame as released. Right: developed through ${negName} and ${printName}.`}
        loupe={loupe}
        busy={busy || tick < 0}
        before={<img ref={before} src={srcUrl} alt="" crossOrigin="anonymous" decoding="async" draggable={false} />}
        after={state === "fallback"
          ? <img className="kf-dark-fallback" src={fallbackSrc} alt={`${frame.alt}, developed by Kinora`} decoding="async" draggable={false} />
          : <canvas ref={canvas} role="img" aria-label={`${frame.alt}, developed live through ${negName} on ${printName}`} data-testid="landing-live-canvas" />}
      />

      <p className="kf-dark-now" aria-live="polite">
        <span className="kf-mono" aria-hidden>{frame.code}</span>
        <b>{negName}</b> <span aria-hidden>→</span> <b>{printName}</b>
        <span className="kf-dim">{process}</span>
        <span className={"kf-status" + (busy ? " is-busy" : "")} aria-hidden>{state === "fallback" ? "Finished render" : busy ? "Developing" : "Live"}</span>
      </p>
      {state === "fallback" && <p className="kf-note">This browser can't run the live engine (it needs WebGL2), so you're seeing a finished render. Develop needs WebGL2 too.</p>}

      <div className="kf-dark-controls">
        <fieldset className="kf-group" disabled={state !== "live"}>
          <legend>Stock</legend>
          <label className="kf-field">
            <span className="kf-field-k">Negative</span>
            <select value={neg} onChange={ev => setNeg(ev.target.value)} data-testid="landing-negative">
              {NEG_GROUPS.map(g => <optgroup key={g.k} label={g.k}>{g.list.map(n => <option key={n.id} value={n.id}>{n.name}</option>)}</optgroup>)}
            </select>
          </label>
          <label className="kf-field">
            <span className="kf-field-k">Print</span>
            <select value={shownPrint} onChange={ev => setPrint(ev.target.value)} disabled={bw} data-testid="landing-print">
              {(bw ? PRINT_STOCKS.filter(p => p.id === BW_PRINT) : COLOR_PRINTS).map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </label>
          <Seg label="Development" value={push} options={PUSH.map(p => ({ id: p.v, label: p.label }))} onChange={setPush} testid="landing-push" />
          <label className="kf-switch">
            <input type="checkbox" checked={bleach} onChange={ev => setBleach(ev.target.checked)} />
            <span>Bleach bypass</span>
          </label>
        </fieldset>
        <fieldset className="kf-group" disabled={state !== "live"}>
          <legend>Texture</legend>
          <Seg label="Grain format" value={gauge} options={GAUGES} onChange={setGauge} testid="landing-gauge" />
          <label className="kf-field">
            <span className="kf-field-k">Halation <b className="kf-mono">{Math.round(halation * 100)}</b></span>
            <input type="range" className="kf-range" min={0} max={1} step={0.05} value={halation} onChange={ev => setHalation(+ev.target.value)} />
          </label>
          <label className="kf-field">
            <span className="kf-field-k">Layer interaction <b className="kf-mono">{Math.round(dir * 100)}</b></span>
            <input type="range" className="kf-range" min={0} max={1} step={0.05} value={dir} onChange={ev => setDir(+ev.target.value)} data-testid="landing-dir" />
          </label>
          <label className="kf-switch">
            <input type="checkbox" checked={skin} onChange={ev => setSkin(ev.target.checked)} />
            <span>Skin protect</span>
          </label>
        </fieldset>
        <fieldset className="kf-group kf-group-wide" disabled={state !== "live"}>
          <legend>Light &amp; filter</legend>
          <div className="kf-group-row">
            <Seg label="Light leak" value={leak} options={LEAKS} onChange={setLeak} testid="landing-leak" />
            {leak !== "none" && <Seg label="From" value={edge} options={EDGES} onChange={setEdge} testid="landing-edge" />}
          </div>
          {leak !== "none" && (
            <div className="kf-group-row">
              {leak !== "glow" && (
                <label className="kf-switch">
                  <input type="checkbox" checked={sprocket} onChange={ev => setSprocket(ev.target.checked)} data-testid="landing-sprocket" />
                  <span>Sprocket holes</span>
                </label>
              )}
              <button type="button" className="kf-chip" onClick={() => setRoll(r => r + 1)} data-testid="landing-newroll">
                New roll <span className="kf-mono" aria-hidden>#{String(roll).padStart(2, "0")}</span>
              </button>
            </div>
          )}
          <Seg label="Diffusion filter" value={mist} options={MISTS} onChange={setMist} testid="landing-mist" />
        </fieldset>
      </div>
    </div>
  );
}
