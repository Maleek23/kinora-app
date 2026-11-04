import { useRef, useState } from "react";
import { TECH_DATA } from "./technical-data";

/**
 * "How film happens": the five stages a picture goes through on film, each
 * with a small diagram (drawn from Kinora's own film data where it plots
 * numbers) and the Kinora controls that act at that stage.
 */

const LOG2 = Math.log10(2);
const WL = TECH_DATA.wavelengths as readonly number[];
const NEG = TECH_DATA.negative;

// ---------------------------------------------------------------- diagrams
const sx = (nm: number) => 40 + ((nm - 380) / 400) * 420;

export function LightDiagram() {
  // Spectral sensitivity of the daylight cine negative, normalised per layer
  const ls = NEG.logSensitivity as readonly (readonly number[])[];
  const lines = ls.map(layer => {
    const max = Math.max(...layer);
    return layer.map((v, i) => `${i ? "L" : "M"}${sx(WL[i]).toFixed(1)},${(214 - Math.max(0, (v - max + 3) / 3) * 170).toFixed(1)}`).join("");
  });
  const cls = ["kn-d-red", "kn-d-green", "kn-d-blue"];
  return (
    <svg viewBox="0 0 480 300" role="img" aria-labelledby="kn-d-light">
      <title id="kn-d-light">Spectral sensitivity of the three layers of a daylight cine negative, from 380 to 780 nanometres</title>
      <defs>
        <linearGradient id="kn-spec" x1="0" x2="1">
          {[["0", "#5a2a8a"], ["0.12", "#3b3fd1"], ["0.25", "#1c8fd8"], ["0.37", "#20b07a"], ["0.48", "#9bcc2a"], ["0.55", "#f2d22a"], ["0.63", "#f39a1f"], ["0.75", "#e3401c"], ["1", "#6d1010"]].map(([o, c]) => <stop key={o} offset={o} stopColor={c} />)}
        </linearGradient>
      </defs>
      <rect x="40" y="232" width="420" height="10" rx="2" fill="url(#kn-spec)" />
      {[400, 500, 600, 700].map(nm => (
        <g key={nm}>
          <line x1={sx(nm)} x2={sx(nm)} y1="40" y2="226" className="kn-d-grid" />
          <text x={sx(nm)} y="262" className="kn-d-tick" textAnchor="middle">{nm}</text>
        </g>
      ))}
      <text x="460" y="286" className="kn-d-axis" textAnchor="end">wavelength, nm</text>
      {lines.map((d, i) => <path key={i} d={d} className={`kn-d-line ${cls[i]}`} />)}
      <text x={sx(445)} y="34" className="kn-d-lab kn-d-blue-t" textAnchor="middle">blue layer</text>
      <text x={sx(548)} y="34" className="kn-d-lab kn-d-green-t" textAnchor="middle">green layer</text>
      <text x={sx(655)} y="34" className="kn-d-lab kn-d-red-t" textAnchor="middle">red layer</text>
    </svg>
  );
}

function NegativeDiagram() {
  const layers = [
    { y: 52, h: 34, label: "Blue-sensitive · yellow dye", c: "#d9b64a" },
    { y: 90, h: 10, label: "Yellow filter", c: "#e9d58a" },
    { y: 104, h: 34, label: "Green-sensitive · magenta dye", c: "#b8507f" },
    { y: 142, h: 34, label: "Red-sensitive · cyan dye", c: "#3f8f9a" },
    { y: 180, h: 46, label: "Base", c: "transparent" },
  ];
  // Fixed pseudo-random grain specks, so the drawing is stable
  const specks = Array.from({ length: 70 }, (_, i) => {
    const l = layers[[0, 2, 3][i % 3]];
    return { x: 30 + ((i * 97) % 214), y: l.y + 5 + ((i * 53) % (l.h - 10)), r: 1.2 + ((i * 7) % 3) * 0.5 };
  });
  return (
    <svg viewBox="0 0 480 300" role="img" aria-labelledby="kn-d-neg">
      <title id="kn-d-neg">Cross-section of a colour negative: three light-sensitive layers above the base; light reflected from the base comes back into the red layer as halation</title>
      {layers.map(l => (
        <g key={l.label}>
          <rect x="24" y={l.y} width="226" height={l.h} rx="2" fill={l.c} fillOpacity={l.c === "transparent" ? 0 : 0.28} className="kn-d-layer" />
          <text x="262" y={l.y + l.h / 2 + 4} className="kn-d-lab">{l.label}</text>
        </g>
      ))}
      {specks.map((s, i) => <circle key={i} cx={s.x} cy={s.y} r={s.r} className="kn-d-speck" />)}
      <path d="M120 14 L120 222" className="kn-d-ray" markerEnd="url(#kn-arrow)" />
      <path d="M120 222 L166 150" className="kn-d-ray kn-d-bounce" />
      <circle cx="166" cy="152" r="16" className="kn-d-halo" />
      <text x="120" y="10" className="kn-d-tick" textAnchor="middle">light</text>
      <text x="24" y="252" className="kn-d-lab kn-d-red-t">reflected off the base: halation</text>
      <defs>
        <marker id="kn-arrow" viewBox="0 0 8 8" refX="4" refY="4" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0 8 4 0 8z" className="kn-d-arrowhead" /></marker>
      </defs>
    </svg>
  );
}

export function DevelopDiagram() {
  // Green-layer datasheet curve in stops from mid grey, and the push/pull model on it
  const pts = NEG.curves[1] as readonly (readonly number[])[];
  const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
  const at = (s: number) => {
    if (s <= xs[0]) return ys[0];
    if (s >= xs[xs.length - 1]) return ys[ys.length - 1];
    let i = 0; while (xs[i + 1] < s) i++;
    return ys[i] + ((ys[i + 1] - ys[i]) * (s - xs[i])) / (xs[i + 1] - xs[i]);
  };
  const M = TECH_DATA.pushModel;
  const curve = (push: number) => {
    const g = TECH_DATA.dev.find(d => d.push === push)!.gamma;
    const shift = (push > 0 ? M.pushSpeed * push : M.pullSpeed * push) / LOG2;
    const fog = push > 0 ? M.pushFog * push : 0;
    const d0 = ys[0];
    let d = "";
    for (let s = -8; s <= 8.001; s += 0.25) {
      const D = g * (at(s + shift) - d0) + fog + d0;
      d += `${d ? "L" : "M"}${(40 + ((s + 8) / 16) * 420).toFixed(1)},${(236 - (D / 3.2) * 200).toFixed(1)}`;
    }
    return d;
  };
  return (
    <svg viewBox="0 0 480 300" role="img" aria-labelledby="kn-d-dev">
      <title id="kn-d-dev">Characteristic curve of the green layer: density against exposure in stops, for normal development, one stop push and one stop pull</title>
      {[-8, -4, 0, 4, 8].map(s => (
        <g key={s}>
          <line x1={40 + ((s + 8) / 16) * 420} x2={40 + ((s + 8) / 16) * 420} y1="30" y2="236" className="kn-d-grid" />
          <text x={40 + ((s + 8) / 16) * 420} y="256" className="kn-d-tick" textAnchor="middle">{s > 0 ? `+${s}` : s}</text>
        </g>
      ))}
      {[0, 1, 2, 3].map(D => <text key={D} x="30" y={240 - (D / 3.2) * 200} className="kn-d-tick" textAnchor="end">{D}</text>)}
      <text x="460" y="284" className="kn-d-axis" textAnchor="end">stops from mid grey</text>
      <text x="16" y="22" className="kn-d-axis">density</text>
      <path d={curve(-1)} className="kn-d-line kn-d-soft" />
      <path d={curve(1)} className="kn-d-line kn-d-accent" />
      <path d={curve(0)} className="kn-d-line kn-d-ink" />
      <text x="452" y="168" className="kn-d-lab kn-d-accent-t" textAnchor="end">push +1 · 220 s</text>
      <text x="452" y="192" className="kn-d-lab" textAnchor="end">normal · 180 s</text>
      <text x="452" y="216" className="kn-d-lab kn-d-soft-t" textAnchor="end">pull −1 · 150 s</text>
    </svg>
  );
}

function PrintDiagram() {
  const lamps = [["R", "#d4553f", 25], ["G", "#3e9a64", 24], ["B", "#4b6fd1", 27]] as const;
  return (
    <svg viewBox="0 0 480 300" role="img" aria-labelledby="kn-d-print">
      <title id="kn-d-print">Printing: red, green and blue printer light shines through the negative onto print stock; each lamp is set in printer points of a twelfth of a stop</title>
      {lamps.map(([k, c, pts], i) => (
        <g key={k}>
          <rect x="24" y={52 + i * 70} width="64" height="48" rx="6" className="kn-d-box" />
          <circle cx="44" cy={76 + i * 70} r="9" fill={c} />
          <text x="60" y={73 + i * 70} className="kn-d-lab">{k}</text>
          <text x="60" y={88 + i * 70} className="kn-d-tick kn-d-mono">{pts}</text>
          <path d={`M92 ${76 + i * 70} L196 150`} stroke={c} className="kn-d-beam" />
        </g>
      ))}
      <rect x="198" y="96" width="22" height="108" rx="2" className="kn-d-negstrip" />
      <text x="209" y="222" className="kn-d-tick" textAnchor="middle">negative</text>
      <path d="M222 150 L322 150" className="kn-d-ray" markerEnd="url(#kn-arrow2)" />
      <rect x="326" y="96" width="22" height="108" rx="2" className="kn-d-printstrip" />
      <text x="337" y="222" className="kn-d-tick" textAnchor="middle">print</text>
      <text x="368" y="132" className="kn-d-lab">1 point</text>
      <text x="368" y="150" className="kn-d-tick kn-d-mono">= 1/12 stop</text>
      <text x="368" y="168" className="kn-d-tick kn-d-mono">≈ 0.025 log E</text>
      <text x="24" y="282" className="kn-d-axis">printer lights, in points</text>
      <defs>
        <marker id="kn-arrow2" viewBox="0 0 8 8" refX="4" refY="4" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0 8 4 0 8z" className="kn-d-arrowhead" /></marker>
      </defs>
    </svg>
  );
}

function ScreenDiagram() {
  // A vectorscope: the skin line sits at about 123 degrees on a standard scope
  const cx = 150, cy = 150, R = 104;
  const pt = (deg: number, r: number) => [cx + Math.cos((deg * Math.PI) / 180) * r, cy - Math.sin((deg * Math.PI) / 180) * r];
  const [lx, ly] = pt(123, R);
  const dots = Array.from({ length: 26 }, (_, i) => pt(123 + ((i * 37) % 23) - 11, 26 + ((i * 29) % 52)));
  return (
    <svg viewBox="0 0 480 300" role="img" aria-labelledby="kn-d-screen">
      <title id="kn-d-screen">A vectorscope with the skin line; skin tones cluster along it, and Kinora keeps faces near it under any look</title>
      <circle cx={cx} cy={cy} r={R} className="kn-d-scope" />
      <circle cx={cx} cy={cy} r={R / 2} className="kn-d-grid" fill="none" />
      <line x1={cx - R} x2={cx + R} y1={cy} y2={cy} className="kn-d-grid" />
      <line x1={cx} x2={cx} y1={cy - R} y2={cy + R} className="kn-d-grid" />
      <line x1={cx} y1={cy} x2={lx} y2={ly} className="kn-d-skinline" />
      {dots.map(([x, y], i) => <circle key={i} cx={x} cy={y} r="2.4" className="kn-d-skindot" />)}
      <text x={lx - 4} y={ly - 8} className="kn-d-lab kn-d-accent-t" textAnchor="end">skin line</text>
      <rect x="300" y="78" width="156" height="100" rx="6" className="kn-d-box" />
      <rect x="310" y="88" width="136" height="80" rx="2" className="kn-d-screenfill" />
      <rect x="360" y="182" width="36" height="6" rx="2" className="kn-d-box" />
      <text x="378" y="214" className="kn-d-lab" textAnchor="middle">display · LUT</text>
      <text x="378" y="232" className="kn-d-tick" textAnchor="middle">Rec.709 / sRGB</text>
    </svg>
  );
}

// ---------------------------------------------------------------- stages
const STAGES = [
  {
    id: "light", name: "Light", Diagram: LightDiagram,
    title: "Light lands on three layers",
    body: "A colour negative has three emulsions, each seeing its own slice of the spectrum. Kinora turns every pixel into a smooth spectrum and weighs it against the stock's measured sensitivity curves, so two colours that look alike can still record differently, as they do on film.",
    controls: ["Look · film stock", "Exposure", "Film white balance"],
  },
  {
    id: "negative", name: "Negative", Diagram: NegativeDiagram,
    title: "The emulsion scatters and records",
    body: "Bright light spreads inside the emulsion and bounces off the base back into the red layer. Silver crystals become dye clouds, which is where grain comes from. A roll exposed to stray light picks up a burn along its edge.",
    controls: ["Halation", "Grain", "Edge burn"],
  },
  {
    id: "develop", name: "Develop", Diagram: DevelopDiagram,
    title: "Development sets the contrast",
    body: "Exposure becomes density along the stock's characteristic curve. Push the film and develop longer, and contrast and fog rise while shadows thin. Pull it and the curve softens. A pre-flash lifts the toe before the picture is taken.",
    controls: ["Print Lab · push / pull", "Print Lab · pre-flash"],
  },
  {
    id: "print", name: "Print", Diagram: PrintDiagram,
    title: "The negative is printed",
    body: "Printer light shines through the negative onto print stock, balanced so mid grey prints at its aim. Timers trim each lamp in points. Skip the bleach and silver stays in the print beside the dye.",
    controls: ["Print Lab · print stock", "Printer points", "Bleach bypass"],
  },
  {
    id: "screen", name: "Screen", Diagram: ScreenDiagram,
    title: "Projected, scanned, then graded",
    body: "The print is projected under a lamp, or the negative is scanned and inverted, and the result lands on a display. Here Kinora keeps faces believable under any look and hands the colour to your editor as a LUT.",
    controls: ["Skin", "Grade", "LUT export"],
  },
] as const;

export function FilmPipeline() {
  const [i, setI] = useState(0);
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);
  const s = STAGES[i];
  const go = (n: number) => { const k = (n + STAGES.length) % STAGES.length; setI(k); tabs.current[k]?.focus(); };
  return (
    <div className="kn-pipe">
      <div className="kn-pipe-tabs" role="tablist" aria-label="Stages of film">
        {STAGES.map((st, k) => (
          <button
            key={st.id}
            ref={el => { tabs.current[k] = el; }}
            role="tab"
            id={`kn-tab-${st.id}`}
            aria-selected={k === i}
            aria-controls="kn-pipe-panel"
            tabIndex={k === i ? 0 : -1}
            className="kn-pipe-tab"
            data-testid={`landing-stage-${st.id}`}
            onClick={() => setI(k)}
            onKeyDown={e => {
              if (e.key === "ArrowRight" || e.key === "ArrowDown") { e.preventDefault(); go(k + 1); }
              if (e.key === "ArrowLeft" || e.key === "ArrowUp") { e.preventDefault(); go(k - 1); }
              if (e.key === "Home") { e.preventDefault(); go(0); }
              if (e.key === "End") { e.preventDefault(); go(STAGES.length - 1); }
            }}
          >
            <span className="kn-pipe-n">{String(k + 1).padStart(2, "0")}</span>
            <span>{st.name}</span>
          </button>
        ))}
      </div>
      <div className="kn-pipe-panel" role="tabpanel" id="kn-pipe-panel" aria-labelledby={`kn-tab-${s.id}`}>
        <figure className="kn-pipe-fig"><s.Diagram /></figure>
        <div className="kn-pipe-copy">
          <h3>{s.title}</h3>
          <p>{s.body}</p>
          <p className="kn-pipe-in">In Kinora</p>
          <ul className="kn-chips">
            {s.controls.map(c => <li key={c}>{c}</li>)}
          </ul>
          <div className="kn-pipe-step">
            <button type="button" onClick={() => go(i - 1)} disabled={i === 0} aria-label="Previous stage">←</button>
            <span className="kn-mono">{i + 1} / {STAGES.length}</span>
            <button type="button" onClick={() => go(i + 1)} disabled={i === STAGES.length - 1} aria-label="Next stage">→</button>
          </div>
        </div>
      </div>
    </div>
  );
}
