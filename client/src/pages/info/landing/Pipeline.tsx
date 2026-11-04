import { useEffect, useMemo, useRef, useState } from "react";
import { FILM_DATA, LiveEngine, POINT_STOPS, PUSH_MODEL, devGamma, loadBitmap, paramsFor } from "./engine";
import { sized } from "./Picture";
import { useTween } from "./motion";

/**
 * Light → layers → develop → print → screen, on one pixel you pick from a
 * live preview. Development (push/pull) and printer points re-render the
 * preview with the real engine and move the datasheet curves they act on.
 *
 * The preview and the final colours are the engine's own output. The
 * negative's colour and the layer exposures are a simple reading of the same
 * datasheet curves (a grey-card anchor, no spectral step), labelled as such.
 */
const NEG = "kodak5207", PRINT = "kodak2383";
const LOG2 = Math.log10(2);
const STAGES = [
  { id: "light", name: "Light", title: "Light comes in", body: "The lens forms an image: a mix of wavelengths at every point. A digital sensor counts it in three channels. Film is about to do something different with it." },
  { id: "layers", name: "Layers", title: "Three layers each take their share", body: "A colour negative stacks three emulsions, sensitive to red, green and blue light. Each records its own exposure, on its own curve. The bars show this pixel's exposure per layer, in stops from a grey card." },
  { id: "develop", name: "Develop", title: "Development turns exposure into dye", body: "The developer builds cyan, magenta and yellow dye where light landed, so the negative comes out inverted with an orange base. Push it and the curves steepen and gain speed; pull it and they flatten." },
  { id: "print", name: "Print", title: "The print reads the negative", body: "Printing shines light through the negative onto print film, which has its own curves: this is where film contrast and colour really come from. Printer points set how much light. More points, a darker print." },
  { id: "screen", name: "Screen", title: "The print, on your screen", body: "Kinora bakes the whole chain into one 3D LUT and a texture pass, so Develop, Shoot and your editor all show the same picture." },
] as const;
type StageId = typeof STAGES[number]["id"];

const lin = (c: number) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
const enc = (v: number) => { const c = Math.max(0, Math.min(1, v)); return c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - 0.055; };
const rgbCss = (c: number[]) => `rgb(${c.map(v => Math.round(Math.max(0, Math.min(1, v)) * 255)).join(",")})`;

/** Datasheet curve of one layer, in log10 H, as a function. */
function curveFn(id: string, ch: number) {
  const f = FILM_DATA.films[id];
  const k = f.exposureBase === 2 ? LOG2 : 1;
  const c = f.curves[ch].map(([x, d]) => [x * k, d] as [number, number]);
  return (x: number) => {
    if (x <= c[0][0]) return c[0][1];
    for (let i = 1; i < c.length; i++) if (x <= c[i][0]) { const [a, da] = c[i - 1], [b, db] = c[i]; return da + ((db - da) * (x - a)) / (b - a || 1); }
    return c[c.length - 1][1];
  };
}
function range(id: string) {
  const f = FILM_DATA.films[id];
  const k = f.exposureBase === 2 ? LOG2 : 1;
  const xs = f.curves.flat().map(p => p[0] * k);
  return [Math.min(...xs), Math.max(...xs)] as const;
}
/** log H where the green layer sits 40% of the way up its curve: our grey-card anchor. */
function greyAnchor(id: string) {
  const g = curveFn(id, 1), [x0, x1] = range(id);
  const d0 = g(x0), d1 = g(x1), aim = d0 + 0.4 * (d1 - d0);
  for (let i = 0; i <= 200; i++) { const x = x0 + ((x1 - x0) * i) / 200; if (g(x) >= aim) return x; }
  return (x0 + x1) / 2;
}

function MiniCurves({ id, shift, gain, fog, mark, label }: { id: string; shift: number; gain: number; fog: number; mark: number[] | null; label: string }) {
  const W = 300, H = 170, L = 30, T = 10, B = 24, R = 8;
  const [x0, x1] = useMemo(() => range(id), [id]);
  const fns = useMemo(() => [0, 1, 2].map(c => curveFn(id, c)), [id]);
  const n = 48;
  const target = useMemo(() => fns.flatMap(f => Array.from({ length: n }, (_, i) => { const x = x0 + ((x1 - x0) * i) / (n - 1); return gain * f(x + shift) + fog; })), [fns, x0, x1, shift, gain, fog]);
  const v = useTween(target, 380);
  const ymax = 3.2;
  const sx = (x: number) => L + ((x - x0) / (x1 - x0)) * (W - L - R);
  const sy = (y: number) => T + (H - T - B) * (1 - y / ymax);
  const cols = ["var(--kf-red)", "var(--kf-green)", "var(--kf-blue)"];
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="kf-mini" role="img" aria-label={label}>
      {[0, 1, 2, 3].map(y => <g key={y}><line x1={L} x2={W - R} y1={sy(y)} y2={sy(y)} className="kf-grid" /><text x={L - 6} y={sy(y) + 3} className="kf-tick" textAnchor="end">{y}</text></g>)}
      {[0, 1, 2].map(c => (
        <path key={c} className="kf-curve" stroke={cols[c]} d={Array.from({ length: n }, (_, i) => `${i ? "L" : "M"}${sx(x0 + ((x1 - x0) * i) / (n - 1)).toFixed(1)},${sy(v[c * n + i]).toFixed(1)}`).join("")} />
      ))}
      {mark && mark.map((x, c) => x >= x0 && x <= x1 && <circle key={c} cx={sx(x)} cy={sy(gain * fns[c](x + shift) + fog)} r={4} fill={cols[c]} stroke="var(--kf-bg)" strokeWidth={1.5} />)}
      <text x={W - R} y={H - 6} className="kf-tick" textAnchor="end">log exposure →</text>
      <text x={L} y={H - 6} className="kf-tick">density ↑</text>
    </svg>
  );
}

export default function Pipeline() {
  const [i, setI] = useState(0);
  const [push, setPush] = useState(0);
  const [points, setPoints] = useState(0);
  const [pt, setPt] = useState({ x: 0.62, y: 0.42 }); // sample pixel, fraction of the frame
  const [srcPx, setSrcPx] = useState<number[] | null>(null);
  const [outPx, setOutPx] = useState<number[] | null>(null);
  const [live, setLive] = useState<"loading" | "live" | "off">("loading");
  const canvas = useRef<HTMLCanvasElement>(null);
  const engine = useRef<LiveEngine | null>(null);
  const srcCtx = useRef<CanvasRenderingContext2D | null>(null);
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);
  const s = STAGES[i];
  const url = sized("src-lamp", 1280);

  useEffect(() => {
    let ok = true;
    try { engine.current = new LiveEngine(canvas.current!); } catch { setLive("off"); return; }
    loadBitmap(url).then(img => {
      if (!ok || !engine.current) return;
      engine.current.setSource(img as HTMLImageElement);
      const c = document.createElement("canvas"); c.width = (img as HTMLImageElement).naturalWidth; c.height = (img as HTMLImageElement).naturalHeight;
      const ctx = c.getContext("2d", { willReadFrequently: true })!; ctx.drawImage(img as HTMLImageElement, 0, 0); srcCtx.current = ctx;
      setLive("live");
    }).catch(() => setLive("off"));
    return () => { ok = false; engine.current?.dispose(); engine.current = null; };
  }, [url]);

  const readOut = () => {
    const c = canvas.current; if (!c || !c.width) return;
    const t = document.createElement("canvas"); t.width = 1; t.height = 1;
    const ctx = t.getContext("2d")!;
    ctx.drawImage(c, Math.floor(pt.x * c.width), Math.floor(pt.y * c.height), 1, 1, 0, 0, 1, 1);
    const d = ctx.getImageData(0, 0, 1, 1).data; setOutPx([d[0] / 255, d[1] / 255, d[2] / 255]);
  };
  useEffect(() => {
    if (live !== "live" || !engine.current) return;
    const p = paramsFor("film-250d", { push, printDensity: points, grain: 0.15, halation: 0.35 });
    const id = requestAnimationFrame(() => engine.current?.render(p, readOut));
    return () => cancelAnimationFrame(id);
  }, [push, points, live]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const ctx = srcCtx.current; if (!ctx) return;
    const { width, height } = ctx.canvas;
    // average a small patch so grain-free picks are stable
    const d = ctx.getImageData(Math.max(0, Math.floor(pt.x * width) - 2), Math.max(0, Math.floor(pt.y * height) - 2), 5, 5).data;
    const a = [0, 0, 0]; for (let k = 0; k < d.length; k += 4) { a[0] += d[k]; a[1] += d[k + 1]; a[2] += d[k + 2]; }
    setSrcPx(a.map(v => v / (d.length / 4) / 255));
    readOut();
  }, [pt, live]); // eslint-disable-line react-hooks/exhaustive-deps

  // Datasheet reading of the pixel (see the note at the top)
  const anchorN = useMemo(() => greyAnchor(NEG), []);
  const shift = push > 0 ? PUSH_MODEL.pushSpeed * push : PUSH_MODEL.pullSpeed * push;
  const gain = devGamma(push), fog = push > 0 ? PUSH_MODEL.pushFog * push : 0;
  const stops = srcPx ? srcPx.map(c => Math.log2(Math.max(1e-4, lin(c)) / 0.18)) : [0, 0, 0];
  const negX = stops.map(st => anchorN + st * LOG2);
  const negD = useMemo(() => [0, 1, 2].map(c => gain * curveFn(NEG, c)(negX[c] + shift) + fog), [negX.join(), gain, shift, fog]); // eslint-disable-line react-hooks/exhaustive-deps
  const base = Math.max(...[0, 1, 2].map(c => Math.pow(10, -curveFn(NEG, c)(-99))));
  const negRgb = negD.map(d => enc((Math.pow(10, -d) / base) * 0.9));
  const printShift = -points * POINT_STOPS * LOG2;

  const go = (n: number) => { const k = (n + STAGES.length) % STAGES.length; setI(k); tabs.current[k]?.focus(); };
  const pickPx = (e: React.MouseEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    setPt({ x: Math.min(0.99, Math.max(0, (e.clientX - r.left) / r.width)), y: Math.min(0.99, Math.max(0, (e.clientY - r.top) / r.height)) });
  };
  const pxKey = (e: React.KeyboardEvent) => {
    const d = e.shiftKey ? 0.08 : 0.02;
    const m: Record<string, [number, number]> = { ArrowLeft: [-d, 0], ArrowRight: [d, 0], ArrowUp: [0, -d], ArrowDown: [0, d] };
    const v = m[e.key]; if (!v) return;
    e.preventDefault(); setPt(p => ({ x: Math.min(0.99, Math.max(0, p.x + v[0])), y: Math.min(0.99, Math.max(0, p.y + v[1])) }));
  };

  const chips: { id: StageId; label: string; node: React.ReactNode }[] = [
    { id: "light", label: "Scene", node: <i style={{ background: srcPx ? rgbCss(srcPx) : undefined }} /> },
    { id: "layers", label: "Layers", node: <span className="kf-bars">{stops.map((st, c) => <i key={c} style={{ height: `${Math.max(6, Math.min(100, 50 + st * 12))}%` }} className={`kf-bar-${c}`} />)}</span> },
    { id: "develop", label: "Negative", node: <i style={{ background: rgbCss(negRgb) }} /> },
    { id: "print", label: "Print", node: <i style={{ background: outPx ? rgbCss(outPx) : undefined }} /> },
    { id: "screen", label: "Screen", node: <i style={{ background: outPx ? rgbCss(outPx) : undefined }} className="kf-chip-screen" /> },
  ];

  return (
    <div className="kf-pipe">
      <div className="kf-pipe-view">
        <div className="kf-pipe-pic" onClick={pickPx} onKeyDown={pxKey} tabIndex={0} role="button"
          aria-label={`Sample pixel at ${Math.round(pt.x * 100)}% across, ${Math.round(pt.y * 100)}% down. Click the picture or use the arrow keys to move it.`}>
          {live === "off" ? <img src={url} alt="" /> : <canvas ref={canvas} aria-hidden />}
          <span className="kf-pick" style={{ left: `${pt.x * 100}%`, top: `${pt.y * 100}%` }} aria-hidden />
          <span className="kf-pipe-tag kf-mono" aria-hidden>N-250D ▸ {push > 0 ? `PUSH ${push}` : push < 0 ? "PULL 1" : "NORMAL"} ▸ {points >= 0 ? "+" : ""}{points} PTS</span>
        </div>
        <ol className="kf-pixel" aria-label="The sample pixel at each stage">
          {chips.map((c, k) => (
            <li key={c.id} className={STAGES[k].id === s.id ? "is-on" : ""}>
              <button type="button" onClick={() => setI(k)} tabIndex={-1} aria-hidden>{c.node}</button>
              <span>{c.label}</span>
            </li>
          ))}
        </ol>
      </div>

      <div className="kf-pipe-side">
        <div className="kf-steps" role="tablist" aria-label="Stages">
          {STAGES.map((st, k) => (
            <button key={st.id} ref={el => { tabs.current[k] = el; }} type="button" role="tab" id={`kf-st-${st.id}`}
              aria-selected={k === i} aria-controls="kf-stage" tabIndex={k === i ? 0 : -1}
              onClick={() => setI(k)} data-testid={`landing-stage-${st.id}`}
              onKeyDown={e => {
                if (e.key === "ArrowRight" || e.key === "ArrowDown") { e.preventDefault(); go(k + 1); }
                if (e.key === "ArrowLeft" || e.key === "ArrowUp") { e.preventDefault(); go(k - 1); }
                if (e.key === "Home") { e.preventDefault(); go(0); }
                if (e.key === "End") { e.preventDefault(); go(STAGES.length - 1); }
              }}>
              <span className="kf-mono" aria-hidden>{k + 1}</span>{st.name}
            </button>
          ))}
        </div>
        <div id="kf-stage" role="tabpanel" aria-labelledby={`kf-st-${s.id}`} className="kf-stage" key={s.id}>
          <h3>{s.title}</h3>
          <p>{s.body}</p>
          {s.id === "layers" && (
            <dl className="kf-layer-read">
              {["Red", "Green", "Blue"].map((c, k) => <div key={c}><dt>{c} layer</dt><dd className="kf-mono">{stops[k] >= 0 ? "+" : ""}{stops[k].toFixed(1)} stops</dd></div>)}
            </dl>
          )}
          {s.id === "develop" && (
            <>
              <div className="kf-field">
                <span className="kf-field-k" id="kf-push-k">Development</span>
                <div className="kf-seg" role="radiogroup" aria-labelledby="kf-push-k">
                  {[[-1, "Pull 1"], [0, "Normal"], [1, "Push 1"], [2, "Push 2"]].map(([v, l]) => (
                    <button key={v} type="button" role="radio" aria-checked={push === v} onClick={() => setPush(v as number)} data-testid={`landing-pipe-push-${v}`}>{l}</button>
                  ))}
                </div>
              </div>
              <MiniCurves id={NEG} shift={shift} gain={gain} fog={fog} mark={negX} label={`Day cine negative curves, ${push === 0 ? "normal development" : push > 0 ? `pushed ${push}` : "pulled 1"}. Dots: the sample pixel.`} />
              <p className="kf-fine">Contrast ×{gain.toFixed(2)}, speed {shift >= 0 ? "+" : ""}{shift.toFixed(2)} log H{fog ? `, fog +${fog.toFixed(2)}` : ""}. Developer times 150 / 180 / 220 / 280 s.</p>
            </>
          )}
          {s.id === "print" && (
            <>
              <label className="kf-field">
                <span className="kf-field-k">Printer points <b className="kf-mono">{points > 0 ? "+" : ""}{points}</b></span>
                <input type="range" className="kf-range" min={-8} max={8} step={1} value={points} onChange={e => setPoints(+e.target.value)} data-testid="landing-pipe-points" />
              </label>
              <MiniCurves id={PRINT} shift={printShift} gain={1} fog={0} mark={null} label={`Standard projection print curves, ${points} printer points`} />
              <p className="kf-fine">One point is 1/12 stop of printer light. The curves slide along the exposure axis; the preview re-develops.</p>
            </>
          )}
          {s.id === "screen" && (
            <p className="kf-code kf-mono">{outPx ? `sRGB ${outPx.map(v => Math.round(v * 255)).join(" · ")}` : "…"}</p>
          )}
          <div className="kf-stage-nav">
            <button type="button" onClick={() => go(i - 1)} disabled={i === 0} aria-label="Previous stage">←</button>
            <span className="kf-mono" aria-hidden>{i + 1} / {STAGES.length}</span>
            <button type="button" onClick={() => go(i + 1)} disabled={i === STAGES.length - 1} aria-label="Next stage">→</button>
          </div>
        </div>
      </div>
    </div>
  );
}
