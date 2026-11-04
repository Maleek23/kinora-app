import { useEffect, useMemo, useRef, useState } from "react";
import { FILM_DATA, PRINT_NEGATIVES, PRINT_STOCKS } from "./engine";
import { useTween } from "./motion";

/**
 * Film datasheets as live charts, straight from Kinora's film data
 * (lib/lab/filmsim/data/films.ts, adapted from spectral_film_lut by J. Lohse,
 * MIT): spectral sensitivity, characteristic curves and dye density. Pick a
 * stock and the curves move to it; hover or use the arrow keys for readouts.
 */
type Tab = "sens" | "curves" | "dye";
const TABS: { id: Tab; label: string }[] = [
  { id: "sens", label: "Spectral sensitivity" },
  { id: "curves", label: "Characteristic curves" },
  { id: "dye", label: "Dye density" },
];
const WL = FILM_DATA.shared.wavelengths;
const N = 64; // samples per curve on the exposure axis
const L = 44, R = 12, T = 22, B = 44;
const LOG2 = Math.log10(2);

const STOCKS = [
  ...PRINT_NEGATIVES.map(n => ({ id: n.id, name: n.name, group: n.kind === "Black & White" ? "B&W negatives" : `${n.kind} negatives` })),
  ...PRINT_STOCKS.filter(p => p.id !== "scan").map(p => ({ id: p.id, name: p.name, group: "Prints" })),
];

interface Series { x: number[]; y: number[][]; xLabel: string; yLabel: string; x0: number; x1: number; y0: number; y1: number; channels: string[]; missing?: boolean }

function series(id: string, tab: Tab): Series {
  const f = FILM_DATA.films[id];
  const mono = f.curves.length === 1;
  const isPrint = f.stage === "print";
  // Channel names: layers as they see light, dyes as they absorb it
  const layers = mono ? ["Silver"] : ["Red layer", "Green layer", "Blue layer"];
  const dyes = mono ? ["Silver"] : ["Cyan dye", "Magenta dye", "Yellow dye"];
  if (tab === "sens") {
    const y = f.logSensitivity.map(l => { const m = Math.max(...l); return l.map(v => Math.max(-3, v - m)); });
    return { x: [...WL], y, xLabel: "Wavelength, nm", yLabel: "Log sensitivity (relative)", x0: 380, x1: 780, y0: -3, y1: 0, channels: layers };
  }
  if (tab === "dye") {
    if (!f.spectralDensity) return { x: [...WL], y: [], xLabel: "Wavelength, nm", yLabel: "Density (normalised)", x0: 380, x1: 780, y0: 0, y1: 1, channels: dyes, missing: true };
    const y = f.spectralDensity.map(l => { const m = Math.max(...l, 1e-6); return l.map(v => Math.max(0, v / m)); });
    return { x: [...WL], y, xLabel: "Wavelength, nm", yLabel: "Density (normalised)", x0: 380, x1: 780, y0: 0, y1: 1, channels: dyes };
  }
  // Characteristic curves, in log10 exposure, resampled to a common grid
  const k = f.exposureBase === 2 ? LOG2 : 1;
  const pts = f.curves.map(c => c.map(([x, d]) => [x * k, d] as [number, number]));
  const x0 = Math.min(...pts.flat().map(p => p[0])), x1 = Math.max(...pts.flat().map(p => p[0]));
  const xs = Array.from({ length: N }, (_, i) => x0 + ((x1 - x0) * i) / (N - 1));
  const y = pts.map(c => xs.map(x => {
    if (x <= c[0][0]) return c[0][1];
    for (let i = 1; i < c.length; i++) if (x <= c[i][0]) { const [a, da] = c[i - 1], [b, db] = c[i]; return da + ((db - da) * (x - a)) / (b - a || 1); }
    return c[c.length - 1][1];
  }));
  const ymax = Math.max(...y.flat());
  return { x: xs, y, xLabel: "Log exposure (log H)", yLabel: isPrint ? "Density (status A)" : "Density (status M)", x0, x1, y0: 0, y1: Math.ceil(ymax * 2) / 2, channels: dyes };
}

const COLORS = ["var(--kf-red)", "var(--kf-green)", "var(--kf-blue)"];

export default function FilmCharts() {
  const [tab, setTab] = useState<Tab>("sens");
  const [stock, setStock] = useState("kodak5219");
  const [hover, setHover] = useState<number | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const [W, setW] = useState(900);
  useEffect(() => {
    const el = box.current; if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(([e]) => setW(Math.max(280, Math.round(e.contentRect.width))));
    ro.observe(el); return () => ro.disconnect();
  }, []);
  const H = Math.round(Math.min(400, Math.max(240, W * 0.4))), PW = W - L - R, PH = H - T - B;
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);
  const target = useMemo(() => series(stock, tab), [stock, tab]);
  // Flatten to numbers so the tween can move every point (and the axes) together
  const flat = useMemo(() => {
    const ys = [0, 1, 2].map(c => target.y[c] ?? target.y[0] ?? target.x.map(() => target.y0));
    return [target.x0, target.x1, target.y0, target.y1, ...target.x, ...ys.flat()];
  }, [target]);
  const v = useTween(flat, 520);
  const n = target.x.length;
  const [x0, x1, y0, y1] = v;
  const xs = v.slice(4, 4 + n), ys = [0, 1, 2].map(c => v.slice(4 + n + c * n, 4 + n + (c + 1) * n));
  const sx = (x: number) => L + ((x - x0) / (x1 - x0 || 1)) * PW;
  const sy = (y: number) => T + PH - ((y - y0) / (y1 - y0 || 1)) * PH;
  const chans = target.y.length || (target.missing ? 0 : 1);
  const paths = ys.slice(0, Math.max(1, chans)).map(y => xs.map((x, i) => `${i ? "L" : "M"}${sx(x).toFixed(1)},${sy(y[i]).toFixed(1)}`).join(""));
  const xticks = tab === "curves"
    ? Array.from({ length: 12 }, (_, i) => Math.ceil(x0) + i).filter(t => t <= x1 + 1e-6)
    : [400, 450, 500, 550, 600, 650, 700, 750];
  const ystep = tab === "sens" ? 1 : tab === "dye" ? 0.25 : y1 - y0 > 3 ? 1 : 0.5;
  const yticks = Array.from({ length: Math.floor((y1 - y0) / ystep + 1e-6) + 1 }, (_, i) => y0 + i * ystep);
  const info = FILM_DATA.films[stock];
  const name = STOCKS.find(s => s.id === stock)?.name ?? stock;

  const pick = (e: React.PointerEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const x = ((e.clientX - r.left) / r.width) * W;
    const i = Math.round(((x - L) / PW) * (n - 1));
    setHover(Math.max(0, Math.min(n - 1, i)));
  };
  const keys = (e: React.KeyboardEvent) => {
    const d = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
    if (!d) return;
    e.preventDefault();
    setHover(h => Math.max(0, Math.min(n - 1, (h ?? Math.floor(n / 2)) + d * (e.shiftKey ? 5 : 1))));
  };
  useEffect(() => { setHover(null); }, [tab]);
  const hx = hover !== null ? target.x[hover] : null;
  const readout = hover !== null && !target.missing
    ? target.channels.slice(0, chans).map((c, k) => `${c} ${target.y[k][hover].toFixed(2)}`).join(", ")
    : "";

  return (
    <div className="kf-charts">
      <div className="kf-charts-bar">
        <div className="kf-tabs" role="tablist" aria-label="Datasheet">
          {TABS.map((t, k) => (
            <button key={t.id} ref={el => { tabs.current[k] = el; }} role="tab" type="button" id={`kf-tab-${t.id}`}
              aria-selected={t.id === tab} aria-controls="kf-chart-panel" tabIndex={t.id === tab ? 0 : -1}
              onClick={() => setTab(t.id)} data-testid={`landing-chart-${t.id}`}
              onKeyDown={e => {
                const d = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
                if (!d) return; e.preventDefault();
                const j = (k + d + TABS.length) % TABS.length; setTab(TABS[j].id); tabs.current[j]?.focus();
              }}>{t.label}</button>
          ))}
        </div>
        <label className="kf-field kf-field-inline">
          <span className="kf-field-k">Stock</span>
          <select value={stock} onChange={e => setStock(e.target.value)} data-testid="landing-chart-stock">
            {["Cinema negatives", "Photo negatives", "B&W negatives", "Prints"].map(g => (
              <optgroup key={g} label={g}>{STOCKS.filter(s => s.group === g).map(s => <option key={s.id} value={s.id}>{s.name}</option>)}</optgroup>
            ))}
          </select>
        </label>
      </div>
      <div id="kf-chart-panel" role="tabpanel" aria-labelledby={`kf-tab-${tab}`} className="kf-chart" ref={box}>
        <svg viewBox={`0 0 ${W} ${H}`} role="img" tabIndex={0}
          aria-label={`${TABS.find(t => t.id === tab)!.label} of ${name}. ${target.missing ? "Not in this stock's datasheet." : "Use the arrow keys for values."}`}
          onPointerMove={pick} onPointerLeave={() => setHover(null)} onKeyDown={keys} onBlur={() => setHover(null)}>
          {tab !== "curves" && (
            <rect x={L} y={H - B + 8} width={PW} height={6} rx={1} fill="url(#kf-spectrum)" opacity={0.9} />
          )}
          <defs>
            <linearGradient id="kf-spectrum" x1="0" x2="1">
              {[["0", "#5a2a8a"], ["0.12", "#3b3fd1"], ["0.25", "#1c8fd8"], ["0.37", "#20b07a"], ["0.48", "#9bcc2a"], ["0.55", "#f2d22a"], ["0.63", "#f39a1f"], ["0.75", "#e3401c"], ["1", "#6d1010"]].map(([o, c]) => <stop key={o} offset={o} stopColor={c} />)}
            </linearGradient>
          </defs>
          {yticks.map(t => (
            <g key={"y" + t.toFixed(3)}>
              <line x1={L} x2={W - R} y1={sy(t)} y2={sy(t)} className="kf-grid" />
              <text x={L - 8} y={sy(t) + 4} className="kf-tick" textAnchor="end">{t.toFixed(tab === "sens" ? 0 : tab === "dye" ? 2 : 1)}</text>
            </g>
          ))}
          {xticks.map(t => (
            <text key={"x" + t} x={sx(t)} y={H - B + (tab === "curves" ? 18 : 30)} className="kf-tick" textAnchor="middle">{t}</text>
          ))}
          <text x={W - R} y={H - 4} className="kf-axis" textAnchor="end">{target.xLabel}</text>
          <text x={L} y={T - 6} className="kf-axis">{target.yLabel}</text>
          {!target.missing && paths.map((d, k) => (
            <path key={k} d={d} className="kf-curve" stroke={chans === 1 ? "var(--kf-ink)" : COLORS[k]} />
          ))}
          {target.missing && <text x={L + PW / 2} y={T + PH / 2} className="kf-axis" textAnchor="middle">This stock's datasheet has no dye spectra</text>}
          {hover !== null && hx !== null && !target.missing && (
            <g className="kf-cross">
              <line x1={sx(hx)} x2={sx(hx)} y1={T} y2={T + PH} />
              {target.y.slice(0, chans).map((y, k) => <circle key={k} cx={sx(hx)} cy={sy(y[hover])} r={4} fill={chans === 1 ? "var(--kf-ink)" : COLORS[k]} />)}
            </g>
          )}
        </svg>
        <div className="kf-readout" aria-live="polite">
          {hover !== null && hx !== null && !target.missing ? (
            <>
              <b className="kf-mono">{tab === "curves" ? `log H ${hx.toFixed(2)}` : `${Math.round(hx)} nm`}</b>
              {target.channels.slice(0, chans).map((c, k) => (
                <span key={c}><i style={{ background: chans === 1 ? "var(--kf-ink)" : COLORS[k] }} />{c} <b className="kf-mono">{target.y[k][hover].toFixed(2)}</b></span>
              ))}
              <span className="sr-only">{readout}</span>
            </>
          ) : (
            <span className="kf-dim">
              {name} · {info.stage === "print" ? "print stock" : info.filmType === "negative" ? "camera negative" : "reversal"}{info.iso ? ` · ISO ${info.iso}` : ""}. Hover or use the arrow keys for values.
            </span>
          )}
        </div>
      </div>
    </div>
  );
}
