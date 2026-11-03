import { useRef, useState } from "react";
import { RotateCcw } from "lucide-react";
import type { LabParams } from "@/lib/lab/pipeline";
import {
  HSL_VECTORS, LOG_MID, WHEEL_RING_CSS, wheelsToCdl,
  type Grade, type HslVector, type Wheel,
} from "@/lib/lab/grade";
import { More, Slider } from "./controls";

/**
 * Develop's Grade tab: Grade → Film → Texture.
 * Light, wheels, tone and HSL work on the scene before the film stock sees it;
 * colour finishing and curves shape the final print. Old Tone/Color sliders keep
 * their exact behaviour; the grade adds to them.
 */
export function GradePanel({ params, setParams, lightNotes }: {
  params: LabParams;
  setParams: (p: Partial<LabParams>) => void;
  /** Source notes (phone processing, metadata, film white balance explanation) rendered under Light. */
  lightNotes?: React.ReactNode;
}) {
  const g = params.grade ?? {};
  const setGrade = (patch: Partial<Grade>) => setParams({ grade: { ...(params.grade ?? {}), ...patch } });
  const clearGrade = (keys: (keyof Grade)[]) => {
    const next: Grade = { ...(params.grade ?? {}) };
    for (const k of keys) delete next[k];
    setParams({ grade: Object.keys(next).length ? next : undefined });
  };

  return (
    <div className="grid gap-2" data-testid="lab-grade">
      <p className="text-xs leading-relaxed text-[var(--lab-muted)]">Grade → Film → Texture. Light, wheels, tone and HSL shape the scene before the film stock; finish shapes the print.</p>

      <Section title="Light" open onReset={() => setParams({ exposure: 0, temperature: 0, tint: 0, filmBalance: 0 })} testId="grade-light">
        <Slider label="Exposure" unit=" EV" min={-2} max={2} step={0.05} value={params.exposure} onChange={v => setParams({ exposure: v })} />
        <Slider label="Temperature" min={-1} max={1} value={params.temperature} onChange={v => setParams({ temperature: v })} track="linear-gradient(90deg,#5b8fd6,#9a9a9a,#e0a04a)" />
        <Slider label="Tint" min={-1} max={1} value={params.tint} onChange={v => setParams({ tint: v })} track="linear-gradient(90deg,#4fa86a,#9a9a9a,#c460b4)" />
        <Slider label="Film white balance" min={0} max={1} value={params.filmBalance ?? 0} onChange={v => setParams({ filmBalance: v })} percent />
        {lightNotes}
      </Section>

      <Section title="Wheels" onReset={() => clearGrade(["lift", "gamma", "gain", "cdlSat"])} testId="grade-wheels">
        <p className="text-xs leading-relaxed text-[var(--lab-muted)]">Drag a puck toward a colour; the slider under each wheel moves all three channels. Lift moves the whole picture (offset), Gamma bends the mids (power), Gain scales it (slope). This is a standard ASC CDL, applied before the film.</p>
        <div className="grid grid-cols-3 gap-2">
          <ColourWheel label="Lift" wheel={g.lift} onChange={w => setGrade({ lift: w })} />
          <ColourWheel label="Gamma" wheel={g.gamma} onChange={w => setGrade({ gamma: w })} />
          <ColourWheel label="Gain" wheel={g.gain} onChange={w => setGrade({ gain: w })} />
        </div>
        <More label="Exact values">
          <WheelNumbers grade={g} setGrade={setGrade} />
        </More>
        <Slider label="Saturation (before film)" min={0} max={2} defaultValue={1} value={g.cdlSat ?? 1} onChange={v => setGrade({ cdlSat: v })} percent />
      </Section>

      <Section title="Tone" open onReset={() => { setParams({ contrast: 0, highlights: 0, shadows: 0, rolloff: 0, grade: stripped(params.grade, ["contrast", "pivot", "whites", "blacks"]) }); }} testId="grade-tone">
        <Slider label="Contrast" min={-1} max={1} value={params.contrast} onChange={v => setParams({ contrast: v })} />
        <Slider label="Highlights" min={-1} max={1} value={params.highlights} onChange={v => setParams({ highlights: v })} />
        <Slider label="Shadows" min={-1} max={1} value={params.shadows} onChange={v => setParams({ shadows: v })} />
        <Slider label="Whites" min={-1} max={1} value={g.whites ?? 0} onChange={v => setGrade({ whites: v })} />
        <Slider label="Blacks" min={-1} max={1} value={g.blacks ?? 0} onChange={v => setGrade({ blacks: v })} />
        <Slider label="Highlight roll-off" min={-1} max={1} value={params.rolloff ?? 0} onChange={v => setParams({ rolloff: v })} />
        <More label="Pivot contrast">
          <Slider label="Pivot contrast" min={-1} max={1} value={g.contrast ?? 0} onChange={v => setGrade({ contrast: v })} />
          <Slider label="Pivot" min={0.1} max={0.7} step={0.005} defaultValue={LOG_MID} value={g.pivot ?? LOG_MID} onChange={v => setGrade({ pivot: v })} />
          <p className="text-xs leading-relaxed text-[var(--lab-muted)]">Contrast in log before the film, turning around the pivot so exposure at the pivot stays put. Default pivot is mid grey.</p>
        </More>
      </Section>

      <Section title="Colour" onReset={() => setParams({ saturation: 0, skinBright: 0, skinSat: 0, skinTint: 0, grade: stripped(params.grade, ["vibrance", "hsl", "skinSafe"]) })} testId="grade-colour">
        <Slider label="Saturation" min={-1} max={1} value={params.saturation} onChange={v => setParams({ saturation: v })} />
        <Slider label="Vibrance" min={-1} max={1} value={g.vibrance ?? 0} onChange={v => setGrade({ vibrance: v })} />
        <HslControls grade={g} setGrade={setGrade} />
        <More label="Skin">
          <Slider label="Skin brightness" min={-1} max={1} value={params.skinBright ?? 0} onChange={v => setParams({ skinBright: v })} />
          <Slider label="Skin saturation" min={-1} max={1} value={params.skinSat ?? 0} onChange={v => setParams({ skinSat: v })} />
          <Slider label="Skin tint" min={-1} max={1} value={params.skinTint ?? 0} onChange={v => setParams({ skinTint: v })} track="linear-gradient(90deg,#d6b24a,#9a9a9a,#c460a4)" />
          <p className="text-xs leading-relaxed text-[var(--lab-muted)]">Only skin tones move, softly masked. Tint: left toward golden, right toward rosy.</p>
        </More>
      </Section>

      <Section title="Finish" onReset={() => clearGrade(["fade", "splitShadow", "splitShadowHue", "splitHighlight", "splitHighlightHue", "splitBalance"])} testId="grade-finish">
        <Slider label="Fade" min={0} max={1} value={g.fade ?? 0} onChange={v => setGrade({ fade: v })} percent />
        <p className="text-xs leading-relaxed text-[var(--lab-muted)]">Lifts the blacks toward grey; white stays white.</p>
        <Slider label="Shadow tint" min={0} max={1} value={g.splitShadow ?? 0} onChange={v => setGrade({ splitShadow: v })} percent />
        <Slider label="Shadow hue" min={0} max={360} step={1} unit="°" defaultValue={220} value={g.splitShadowHue ?? 220} onChange={v => setGrade({ splitShadowHue: v })} track={HUE_TRACK} />
        <Slider label="Highlight tint" min={0} max={1} value={g.splitHighlight ?? 0} onChange={v => setGrade({ splitHighlight: v })} percent />
        <Slider label="Highlight hue" min={0} max={360} step={1} unit="°" defaultValue={40} value={g.splitHighlightHue ?? 40} onChange={v => setGrade({ splitHighlightHue: v })} track={HUE_TRACK} />
        <Slider label="Tint balance" min={-1} max={1} value={g.splitBalance ?? 0} onChange={v => setGrade({ splitBalance: v })} />
      </Section>

    </div>
  );
}

const HUE_TRACK = "linear-gradient(90deg,#e04848,#d8c040,#40c050,#40c0c8,#4060e0,#c048c0,#e04848)";

function stripped(g: Grade | undefined, keys: (keyof Grade)[]): Grade | undefined {
  if (!g) return undefined;
  const n: Grade = { ...g };
  for (const k of keys) delete n[k];
  return Object.keys(n).length ? n : undefined;
}

function Section({ title, open, onReset, children, testId }: { title: string; open?: boolean; onReset: () => void; children: React.ReactNode; testId?: string }) {
  return (
    <details open={open} className="group rounded-[12px] border border-[var(--lab-line)] px-3" data-testid={testId}>
      <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 text-sm font-medium">
        <span aria-hidden className="text-[var(--lab-muted)] transition-transform group-open:rotate-90">›</span>
        <span className="flex-1">{title}</span>
        <button type="button" onClick={e => { e.preventDefault(); e.stopPropagation(); onReset(); }}
          aria-label={`Reset ${title}`} title={`Reset ${title}`}
          className="-mr-1 flex h-9 items-center gap-1 rounded-full px-2 text-xs font-normal text-[var(--lab-muted)] hover:bg-[var(--lab-raised)] hover:text-[var(--lab-fg)]">
          <RotateCcw className="h-3.5 w-3.5" />Reset
        </button>
      </summary>
      <div className="grid gap-4 pb-4 pt-1">{children}</div>
    </details>
  );
}

// ---------- colour wheels ----------

const ZERO: Wheel = { x: 0, y: 0, m: 0 };

function ColourWheel({ label, wheel, onChange }: {
  label: string; wheel?: Wheel; onChange: (w: Wheel) => void;
}) {
  const w = wheel ?? ZERO;
  const pad = useRef<HTMLDivElement>(null);
  const lastTap = useRef(0);
  const set = (cx: number, cy: number) => {
    const el = pad.current; if (!el) return;
    const r = el.getBoundingClientRect(), R = r.width / 2;
    let x = (cx - (r.left + R)) / R, y = -(cy - (r.top + R)) / R;
    const d = Math.hypot(x, y); if (d > 1) { x /= d; y /= d; }
    onChange({ ...w, x: round(x), y: round(y) });
  };
  const { angle, amount } = polar(w);
  return (
    <div className="grid justify-items-center gap-1.5">
      <div
        ref={pad}
        role="slider"
        tabIndex={0}
        aria-label={`${label} colour wheel`}
        aria-valuetext={amount ? `${amount}% toward ${hueName(angle)}` : "neutral"}
        data-testid={`wheel-${label.toLowerCase()}`}
        className="relative aspect-square w-full max-w-[112px] touch-none select-none rounded-full outline-none ring-[var(--lab-accent)] focus-visible:ring-2"
        style={{ background: `radial-gradient(circle, #6b6b70 0%, rgba(107,107,112,0.85) 22%, rgba(107,107,112,0) 72%), ${WHEEL_RING_CSS}` }}
        onPointerDown={e => {
          (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
          const now = Date.now();
          if (now - lastTap.current < 320) { onChange({ ...w, x: 0, y: 0 }); lastTap.current = 0; return; }
          lastTap.current = now; set(e.clientX, e.clientY);
        }}
        onPointerMove={e => { if (e.buttons) set(e.clientX, e.clientY); }}
        onKeyDown={e => {
          const step = e.shiftKey ? 0.1 : 0.02;
          const k: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] };
          if (k[e.key]) { e.preventDefault(); onChange({ ...w, x: round(clampU(w.x + k[e.key][0])), y: round(clampU(w.y + k[e.key][1])) }); }
          if (e.key === "Delete" || e.key === "Backspace" || e.key === "0") onChange({ ...w, x: 0, y: 0 });
        }}
      >
        <span aria-hidden className="absolute left-1/2 top-1/2 h-px w-3 -translate-x-1/2 bg-white/40" />
        <span aria-hidden className="absolute left-1/2 top-1/2 h-3 w-px -translate-y-1/2 bg-white/40" />
        <span aria-hidden className="pointer-events-none absolute h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white bg-black/40 shadow"
          style={{ left: `${50 + w.x * 50}%`, top: `${50 - w.y * 50}%` }} />
      </div>
      <span className="text-xs font-medium">{label}</span>
      <input type="range" min={-1} max={1} step={0.01} value={w.m} aria-label={`${label} master`}
        onChange={e => onChange({ ...w, m: Number(e.target.value) })}
        onDoubleClick={() => onChange({ ...w, m: 0 })}
        className="lab-range w-full" style={{ "--from": `${Math.min(50, 50 + w.m * 50)}%`, "--to": `${Math.max(50, 50 + w.m * 50)}%` } as React.CSSProperties} />
    </div>
  );
}
const round = (v: number) => Math.round(v * 1000) / 1000;
const polar = (w: Wheel) => ({ angle: Math.round(((Math.atan2(w.x, w.y) * 180) / Math.PI + 360) % 360), amount: Math.round(Math.min(1, Math.hypot(w.x, w.y)) * 100) });

/** The wheels as numbers: puck direction and strength, master, and the resulting ASC CDL per channel. */
function WheelNumbers({ grade, setGrade }: { grade: Grade; setGrade: (p: Partial<Grade>) => void }) {
  const cdl = wheelsToCdl(grade);
  const rows = [
    { key: "lift" as const, label: "Lift", name: "Offset", vals: cdl.offset },
    { key: "gamma" as const, label: "Gamma", name: "Power", vals: cdl.power },
    { key: "gain" as const, label: "Gain", name: "Slope", vals: cdl.slope },
  ];
  const field = "h-9 w-14 rounded-md border border-[var(--lab-line)] bg-transparent px-1 text-center font-mono text-xs text-[var(--lab-fg)]";
  return (
    <div className="grid gap-3" data-testid="wheel-numbers">
      {rows.map(r => {
        const w = grade[r.key] ?? ZERO, { angle, amount } = polar(w);
        const setPolar = (deg: number, amt: number) => { const t = (deg * Math.PI) / 180, a = Math.max(0, Math.min(1, amt / 100)); setGrade({ [r.key]: { ...w, x: round(Math.sin(t) * a), y: round(Math.cos(t) * a) } }); };
        return (
          <div key={r.key} className="grid gap-1">
            <div className="flex items-center gap-2 text-xs">
              <span className="w-12 font-medium">{r.label}</span>
              <label className="flex items-center gap-1 text-[var(--lab-muted)]"><input type="number" inputMode="numeric" min={0} max={359} value={angle} aria-label={`${r.label} hue in degrees`} onChange={e => setPolar(Number(e.target.value) || 0, amount)} className={field} />°</label>
              <label className="flex items-center gap-1 text-[var(--lab-muted)]"><input type="number" inputMode="numeric" min={0} max={100} value={amount} aria-label={`${r.label} amount in percent`} onChange={e => setPolar(angle, Number(e.target.value) || 0)} className={field} />%</label>
              <label className="flex items-center gap-1 text-[var(--lab-muted)]">M<input type="number" step={0.01} min={-1} max={1} value={w.m} aria-label={`${r.label} master`} onChange={e => setGrade({ [r.key]: { ...w, m: Math.max(-1, Math.min(1, Number(e.target.value) || 0)) } })} className={field} /></label>
            </div>
            <p className="font-mono text-[11px] tabular-nums text-[var(--lab-muted)]">{r.name} {r.vals.map((v, i) => `${"RGB"[i]} ${v.toFixed(3)}`).join("  ")}</p>
          </div>
        );
      })}
    </div>
  );
}
const clampU = (v: number) => Math.max(-1, Math.min(1, v));
function hueName(d: number) { return ["red", "yellow", "green", "cyan", "blue", "magenta"][Math.round(((d % 360) / 60)) % 6]; }

// ---------- HSL ----------

const VECTOR_COLOUR: Record<HslVector, string> = { red: "#e04848", yellow: "#d8c040", green: "#40c050", cyan: "#40c0c8", blue: "#4060e0", magenta: "#c048c0" };

function HslControls({ grade, setGrade }: { grade: Grade; setGrade: (p: Partial<Grade>) => void }) {
  const [vec, setVec] = useState<HslVector>("red");
  const cur = grade.hsl?.[vec] ?? { h: 0, s: 1, l: 1 };
  const put = (p: Partial<{ h: number; s: number; l: number }>) => setGrade({ hsl: { ...(grade.hsl ?? {}), [vec]: { ...cur, ...p } } });
  const changed = (k: HslVector) => { const a = grade.hsl?.[k]; return !!a && (a.h !== 0 || a.s !== 1 || a.l !== 1); };
  return (
    <div className="grid gap-3 rounded-[12px] bg-[var(--lab-raised)]/40 p-3" data-testid="grade-hsl">
      <div className="flex items-center justify-between">
        <span className="text-[13px] font-medium">HSL (before film)</span>
        <label className="flex min-h-9 items-center gap-2 text-xs text-[var(--lab-muted)]">
          <input type="checkbox" className="h-4 w-4 accent-[var(--lab-accent)]" checked={!!grade.skinSafe} onChange={e => setGrade({ skinSafe: e.target.checked })} />
          Protect skin
        </label>
      </div>
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Colour to adjust">
        {HSL_VECTORS.map(k => (
          <button key={k} type="button" onClick={() => setVec(k)} aria-pressed={vec === k} aria-label={k}
            className={`relative flex h-11 w-11 items-center justify-center rounded-full border transition-colors ${vec === k ? "border-[var(--lab-fg)]" : "border-[var(--lab-line)]"}`}>
            <span className="h-5 w-5 rounded-full" style={{ background: VECTOR_COLOUR[k] }} />
            {changed(k) && <span aria-hidden className="absolute right-1 top-1 h-1.5 w-1.5 rounded-full bg-[var(--lab-accent)]" />}
          </button>
        ))}
      </div>
      <Slider label={`${cap(vec)} hue`} min={-60} max={60} step={1} unit="°" value={cur.h} onChange={v => put({ h: v })} />
      <Slider label={`${cap(vec)} saturation`} min={0} max={2} defaultValue={1} value={cur.s} onChange={v => put({ s: v })} percent />
      <Slider label={`${cap(vec)} luminance`} min={0} max={2} defaultValue={1} value={cur.l} onChange={v => put({ l: v })} percent />
    </div>
  );
}
const cap = (s: string) => s[0].toUpperCase() + s.slice(1);
