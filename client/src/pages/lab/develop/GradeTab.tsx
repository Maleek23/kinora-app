import { useState } from "react";
import { HSL_VECTORS, type Grade, type HslVector } from "@/lib/lab/grade";
import type { Histogram } from "@/lib/lab/histogram";
import type { LabParams } from "@/lib/lab/pipeline";
import { ColourWheel, CurvesEditor } from "../GradePanel";
import { TickWheel, type WheelSpec } from "./TickWheel";

const SWATCH: Record<HslVector, string> = { red: "#E04848", yellow: "#D8C040", green: "#40C050", cyan: "#40C0C8", blue: "#4060E0", magenta: "#C048C0" };
const PCT: WheelSpec = { min: 0, max: 200, step: 1, minor: 5, majorEvery: 50, def: 100, fmt: v => `${v}`, lab: v => `${v}`, unitText: "percent" };
const PM100: WheelSpec = { min: -100, max: 100, step: 1, minor: 5, majorEvery: 50, def: 0, fmt: v => (v > 0 ? `+${v}` : `${v}`), lab: v => (v > 0 ? `+${v}` : `${v}`) };
const HUE: WheelSpec = { min: 0, max: 360, step: 1, minor: 10, majorEvery: 60, def: 0, fmt: v => `${v}°`, lab: v => `${v}°`, unitText: "degrees" };

type Mode = "curves" | "palette" | "wheels" | "split";
const MODES: [Mode, string][] = [["curves", "Curves"], ["palette", "Palette"], ["wheels", "Wheels"], ["split", "Split tone"]];

/**
 * Develop's Grade tab: the colourist's tools up front. Curves (with the
 * picture's histogram behind them), a colour palette (HSL per colour), the
 * three CDL wheels and split toning. Everything here is colour, so it goes
 * into LUT exports too.
 */
export function GradeTab({ params, setParams, hist, onFull }: {
  params: LabParams;
  setParams: (p: Partial<LabParams>) => void;
  hist: Histogram | null;
  onFull: () => void;
}) {
  const [mode, setMode] = useState<Mode>(() => {
    try { return (sessionStorage.getItem("kinora.gradeMode") as Mode) || "curves"; } catch { return "curves"; }
  });
  const pick = (m: Mode) => { setMode(m); try { sessionStorage.setItem("kinora.gradeMode", m); } catch { /* private mode */ } };
  const g: Grade = params.grade ?? {};
  const setGrade = (patch: Partial<Grade>) => setParams({ grade: { ...(params.grade ?? {}), ...patch } });
  const clear = (keys: (keyof Grade)[]) => {
    const next: Grade = { ...(params.grade ?? {}) };
    for (const k of keys) delete next[k];
    setParams({ grade: Object.keys(next).length ? next : undefined });
  };
  const resetKeys: Record<Mode, (keyof Grade)[]> = {
    curves: ["curves"], palette: ["hsl", "vibrance", "skinSafe"], wheels: ["lift", "gamma", "gain", "cdlSat"],
    split: ["splitShadow", "splitShadowHue", "splitHighlight", "splitHighlightHue", "splitBalance"],
  };
  const i = MODES.findIndex(m => m[0] === mode);

  return (
    <div className="dk-grade" data-testid="lab-grade-tab">
      <div className="dk-phead">
        <span className="dk-eb">Grade</span>
        <button type="button" className="dk-reset" style={{ marginLeft: "auto" }} onClick={() => clear(resetKeys[mode])}>Reset</button>
      </div>
      <div className="dk-seg" role="radiogroup" aria-label="Grade tool" style={{ "--n": MODES.length, "--i": i } as React.CSSProperties}>
        <span className="dk-seg-i" aria-hidden="true" />
        {MODES.map(([m, label]) => (
          <button key={m} type="button" role="radio" aria-checked={m === mode} onClick={() => pick(m)} data-testid={`grade-mode-${m}`}>{label}</button>
        ))}
      </div>

      {mode === "curves" && (
        <div className="dk-curves">
          <CurvesEditor curves={g.curves} onChange={c => setGrade({ curves: c })} hist={hist} tall />
        </div>
      )}

      {mode === "palette" && <Palette g={g} setGrade={setGrade} />}

      {mode === "wheels" && <>
        <div className="dk-wheels">
          <ColourWheel label="Lift" wheel={g.lift} onChange={w => setGrade({ lift: w })} />
          <ColourWheel label="Gamma" wheel={g.gamma} onChange={w => setGrade({ gamma: w })} />
          <ColourWheel label="Gain" wheel={g.gain} onChange={w => setGrade({ gain: w })} />
        </div>
        <p className="dk-foot">Drag a puck toward a colour: Lift tints the shadows, Gamma the mids, Gain the highlights. The bar under each moves its brightness. Double-tap a wheel to centre it.</p>
        <TickWheel label="Saturation · before film" unit="%" value={Math.round((g.cdlSat ?? 1) * 100)} spec={PCT} onChange={v => setGrade({ cdlSat: v / 100 })} />
      </>}

      {mode === "split" && <>
        <HueRow label="Shadows" hue={g.splitShadowHue ?? 220} amount={g.splitShadow ?? 0}
          onHue={h => setGrade({ splitShadowHue: h })} onAmount={a => setGrade({ splitShadow: a })} />
        <HueRow label="Highlights" hue={g.splitHighlightHue ?? 40} amount={g.splitHighlight ?? 0}
          onHue={h => setGrade({ splitHighlightHue: h })} onAmount={a => setGrade({ splitHighlight: a })} />
        <TickWheel label="Balance · shadows / highlights" value={Math.round((g.splitBalance ?? 0) * 100)} spec={PM100} onChange={v => setGrade({ splitBalance: v / 100 })} />
      </>}

      <button type="button" className="dk-more" onClick={onFull} data-testid="lab-grade-full">
        <span>Everything else<small>Tone and pivot, skin, Print Lab, fade, exact wheel values</small></span>
      </button>
    </div>
  );
}

function Palette({ g, setGrade }: { g: Grade; setGrade: (p: Partial<Grade>) => void }) {
  const [vec, setVec] = useState<HslVector>("red");
  const cur = g.hsl?.[vec] ?? { h: 0, s: 1, l: 1 };
  const put = (p: Partial<{ h: number; s: number; l: number }>) => setGrade({ hsl: { ...(g.hsl ?? {}), [vec]: { ...cur, ...p } } });
  const changed = (k: HslVector) => { const a = g.hsl?.[k]; return !!a && (a.h !== 0 || a.s !== 1 || a.l !== 1); };
  return <>
    <div className="dk-swatches" role="radiogroup" aria-label="Colour to adjust">
      {HSL_VECTORS.map(k => (
        <button key={k} type="button" role="radio" aria-checked={vec === k} aria-label={k} onClick={() => setVec(k)}
          className={changed(k) ? "is-changed" : undefined} style={{ "--sw": SWATCH[k] } as React.CSSProperties} data-testid={`swatch-${k}`}>
          <span />
        </button>
      ))}
    </div>
    <TickWheel label={`${cap(vec)} · hue`} unit="°" value={cur.h} testId="palette-hue"
      spec={{ min: -60, max: 60, step: 1, minor: 5, majorEvery: 30, def: 0, fmt: v => (v > 0 ? `+${v}` : `${v}`), lab: v => `${v}°`, unitText: "degrees" }}
      onChange={v => put({ h: v })} />
    <TickWheel label={`${cap(vec)} · saturation`} unit="%" value={Math.round(cur.s * 100)} spec={PCT} onChange={v => put({ s: v / 100 })} />
    <TickWheel label={`${cap(vec)} · luminance`} unit="%" value={Math.round(cur.l * 100)} spec={PCT} onChange={v => put({ l: v / 100 })} />
    <TickWheel label="Vibrance · all colours" value={Math.round((g.vibrance ?? 0) * 100)} spec={PM100} onChange={v => setGrade({ vibrance: v / 100 })} />
    <label className="dk-check">
      <input type="checkbox" checked={!!g.skinSafe} onChange={e => setGrade({ skinSafe: e.target.checked })} />
      <span>Protect skin tones from palette changes</span>
    </label>
  </>;
}

function HueRow({ label, hue, amount, onHue, onAmount }: { label: string; hue: number; amount: number; onHue: (h: number) => void; onAmount: (a: number) => void }) {
  return (
    <div className="dk-huerow">
      <div className="dk-huehead"><span className="dk-flabel">{label}</span><i style={{ background: `hsl(${hue} 70% 55%)`, opacity: 0.3 + amount * 0.7 }} aria-hidden="true" /></div>
      <TickWheel label={`${label} · hue`} unit="°" value={Math.round(hue)} spec={HUE} onChange={onHue} />
      <TickWheel label={`${label} · amount`} unit="%" value={Math.round(amount * 100)} spec={{ ...PCT, max: 100, def: 0 }} onChange={v => onAmount(v / 100)} />
    </div>
  );
}

const cap = (s: string) => s[0].toUpperCase() + s.slice(1);
