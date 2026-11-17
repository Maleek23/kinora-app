import { useEffect, useRef, useState } from "react";
import { RotateCcw } from "lucide-react";
import { betaStep } from "@/lib/beta";
import { COLOR_PRINT_IDS, PRINT_LAB_KEYS, PRINT_NEGATIVES, PRINT_STOCKS, printLabState, type LabParams } from "@/lib/lab/pipeline";
import type { SkinMeasure } from "@/lib/lab/skin";
import {
  HSL_VECTORS, LOG_MID, WHEEL_RING_CSS, curveFunction, wheelsToCdl,
  type Curves, type Grade, type HslVector, type Pt, type Wheel,
} from "@/lib/lab/grade";
import { Chip, More, Slider } from "./controls";

/**
 * Develop's Grade tab: Grade → Film → Texture.
 * Light, wheels, tone and HSL work on the scene before the film stock sees it;
 * colour finishing and curves shape the final print. Old Tone/Color sliders keep
 * their exact behaviour; the grade adds to them.
 */
export function GradePanel({ params, setParams, lightNotes, skin }: {
  params: LabParams;
  setParams: (p: Partial<LabParams>) => void;
  /** Source notes (phone processing, metadata, film white balance explanation) rendered under Light. */
  lightNotes?: React.ReactNode;
  /** Skin mask overlay toggle and this shot's auto-balance measurement (Develop only). */
  skin?: { mask: boolean; setMask: (on: boolean) => void; measure: SkinMeasure | null };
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
      <p className="text-xs leading-relaxed text-[var(--lab-muted)]">Grade → Film → Texture. Light, wheels, tone and HSL shape the scene before the film stock; finish and curves shape the print.</p>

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

      <Section title="Colour" onReset={() => setParams({ saturation: 0, grade: stripped(params.grade, ["vibrance", "hsl", "skinSafe"]) })} testId="grade-colour">
        <Slider label="Saturation" min={-1} max={1} value={params.saturation} onChange={v => setParams({ saturation: v })} />
        <Slider label="Vibrance" min={-1} max={1} value={g.vibrance ?? 0} onChange={v => setGrade({ vibrance: v })} />
        <HslControls grade={g} setGrade={setGrade} />
      </Section>

      <PrintSection params={params} setParams={setParams} />

      <SkinSection params={params} setParams={setParams} skin={skin} />

      <Section title="Finish" onReset={() => clearGrade(["fade", "splitShadow", "splitShadowHue", "splitHighlight", "splitHighlightHue", "splitBalance"])} testId="grade-finish">
        <Slider label="Fade" min={0} max={1} value={g.fade ?? 0} onChange={v => setGrade({ fade: v })} percent />
        <p className="text-xs leading-relaxed text-[var(--lab-muted)]">Lifts the blacks toward grey; white stays white.</p>
        <Slider label="Shadow tint" min={0} max={1} value={g.splitShadow ?? 0} onChange={v => setGrade({ splitShadow: v })} percent />
        <Slider label="Shadow hue" min={0} max={360} step={1} unit="°" defaultValue={220} value={g.splitShadowHue ?? 220} onChange={v => setGrade({ splitShadowHue: v })} track={HUE_TRACK} />
        <Slider label="Highlight tint" min={0} max={1} value={g.splitHighlight ?? 0} onChange={v => setGrade({ splitHighlight: v })} percent />
        <Slider label="Highlight hue" min={0} max={360} step={1} unit="°" defaultValue={40} value={g.splitHighlightHue ?? 40} onChange={v => setGrade({ splitHighlightHue: v })} track={HUE_TRACK} />
        <Slider label="Tint balance" min={-1} max={1} value={g.splitBalance ?? 0} onChange={v => setGrade({ splitBalance: v })} />
      </Section>

      <Section title="Curves" onReset={() => clearGrade(["curves"])} testId="grade-curves">
        <CurvesEditor curves={g.curves} onChange={c => setGrade({ curves: c })} />
      </Section>
    </div>
  );
}

/**
 * Print Lab: any negative through any print, with the lab's processing options.
 * Everything here is colour, so it is baked into LUT and log exports.
 */
export function PrintSection({ params, setParams: setRaw }: { params: LabParams; setParams: (p: Partial<LabParams>) => void }) {
  // Any Print Lab change ticks "Try Print Lab" on a beta tester's first-run checklist.
  const setParams = (p: Partial<LabParams>) => { betaStep("print_lab"); setRaw(p); };
  const st = printLabState(params);
  const reset = () => setParams(Object.fromEntries(PRINT_LAB_KEYS.map(k => [k, undefined])) as Partial<LabParams>);
  const sel = "min-h-[44px] w-full rounded-lg border border-[var(--lab-line)] bg-[var(--lab-raised)] px-3 text-sm text-[var(--lab-fg)]";
  if (!st) return (
    <Section title="Print" onReset={reset} testId="grade-print">
      <p className="text-xs leading-relaxed text-[var(--lab-muted)]">Print Lab works on film looks. Pick a look from Cinema, Photo or Black &amp; White (or a style built on one) to choose its negative, print and processing.</p>
    </Section>
  );
  const scan = st.print === "scan";
  const prints = st.bw ? PRINT_STOCKS.filter(x => x.id === "kodak2302") : PRINT_STOCKS.filter(x => x.id === "scan" || COLOR_PRINT_IDS.includes(x.id));
  const note = PRINT_STOCKS.find(x => x.id === st.print)?.note;
  const kinds = ["Cinema", "Photo", "Black & White"] as const;
  // Picking the look's own negative/print clears the override, so the look stays as designed
  const pickNeg = (id: string) => setParams({ printNeg: id === st.ownNegative ? undefined : id, printStock: undefined });
  const pickPrint = (id: string) => setParams({ printStock: id === st.ownPrint && st.negative === st.ownNegative ? undefined : id });
  return (
    <Section title="Print" onReset={reset} testId="grade-print">
      <p className="text-xs leading-relaxed text-[var(--lab-muted)]">Print Lab: run any negative through any print, then process it like a film lab would. The print is timed on a grey card, so mid grey stays put while contrast and colour change.</p>
      {st.reversal ? (
        <p className="text-xs leading-relaxed text-[var(--lab-muted)]">This is slide or instant film, viewed directly with no print. Pick a negative to print it instead.</p>
      ) : null}
      <label className="grid gap-1 text-[13px] font-medium">Negative
        <select value={st.reversal ? "" : st.negative} onChange={e => pickNeg(e.target.value)} className={sel} data-testid="print-negative">
          {st.reversal && <option value="" disabled>Slide (viewed directly)</option>}
          {kinds.map(k => (
            <optgroup key={k} label={k}>
              {PRINT_NEGATIVES.filter(n => n.kind === k).map(n => <option key={n.id} value={n.id}>{n.name}{n.id === st.ownNegative ? " (look's own)" : ""}</option>)}
            </optgroup>
          ))}
        </select>
      </label>
      {!st.reversal && <>
        <label className="grid gap-1 text-[13px] font-medium">Print
          <select value={st.print} onChange={e => pickPrint(e.target.value)} className={sel} data-testid="print-stock">
            {prints.map(x => <option key={x.id} value={x.id}>{x.name}{x.id === st.ownPrint && st.negative === st.ownNegative ? " (look's own)" : ""}</option>)}
          </select>
        </label>
        {note && <p className="-mt-2 text-xs leading-relaxed text-[var(--lab-muted)]">{note}</p>}
        <div className="grid gap-2">
          <span className="text-[13px] font-medium">Development</span>
          <div className="flex flex-wrap gap-2" data-testid="print-push">
            {[[-1, "Pull −1"], [0, "Normal"], [1, "Push +1"], [2, "Push +2"]].map(([v, l]) => (
              <Chip key={v} on={st.push === v} onClick={() => setParams({ push: v as number })}>{l}</Chip>
            ))}
          </div>
          <p className="text-xs leading-relaxed text-[var(--lab-muted)]">Push: the film is rated faster and developed longer, so it builds more contrast and density with thinner shadows. Pull does the opposite: softer, with more shadow detail.</p>
        </div>
        <Slider label="Bleach bypass" min={0} max={1} value={st.bleach} onChange={v => setParams({ bleach: v })} percent disabled={scan || st.bw} />
        <p className="-mt-2 text-xs leading-relaxed text-[var(--lab-muted)]">{scan || st.bw ? "Needs a colour print." : "Leaves silver in the print with the dyes: denser blacks, harder contrast, less colour."}</p>
        <Slider label="Pre-flash negative" min={0} max={1} value={st.flashNeg} onChange={v => setParams({ flashNeg: v })} percent />
        <Slider label="Pre-flash print" min={0} max={1} value={st.flashPrint} onChange={v => setParams({ flashPrint: v })} percent disabled={scan} />
        <p className="-mt-2 text-xs leading-relaxed text-[var(--lab-muted)]">Flashing the negative lifts and softens the shadows. Flashing the print stock veils the brightest highlights instead.</p>
        <Slider label="Print density" min={-12} max={12} step={1} digits={0} unit=" pts" value={st.printDensity} onChange={v => setParams({ printDensity: v })} />
        {!st.bw && (
          <More label="Printer lights">
            <Slider label="Red light" min={-8} max={8} step={1} digits={0} unit=" pts" value={st.trims[0]} onChange={v => setParams({ printR: v })} track="linear-gradient(90deg,#d46060,#9a9a9a,#40b8c0)" />
            <Slider label="Green light" min={-8} max={8} step={1} digits={0} unit=" pts" value={st.trims[1]} onChange={v => setParams({ printG: v })} track="linear-gradient(90deg,#50b060,#9a9a9a,#c050b0)" />
            <Slider label="Blue light" min={-8} max={8} step={1} digits={0} unit=" pts" value={st.trims[2]} onChange={v => setParams({ printB: v })} track="linear-gradient(90deg,#5070d0,#9a9a9a,#d0b040)" />
            <p className="text-xs leading-relaxed text-[var(--lab-muted)]">Printer points, as a film timer sets them: one point is a twelfth of a stop of printer light. More red light prints more cyan, more green more magenta, more blue more yellow. Print density moves all three: + is a darker print.</p>
          </More>
        )}
      </>}
    </Section>
  );
}

/** Adaptive skin: keep faces believable under any look (see skin.ts). */
function SkinSection({ params, setParams, skin }: {
  params: LabParams; setParams: (p: Partial<LabParams>) => void;
  skin?: { mask: boolean; setMask: (on: boolean) => void; measure: SkinMeasure | null };
}) {
  const auto = params.skinAuto ?? 0, m = skin?.measure;
  const status = !auto ? null
    : !m ? "Measuring the skin in this shot…"
    : m.hue === null ? "No skin found in this shot, so nothing moves."
    : Math.abs(m.offset) < 1.5 ? `Skin found in ${pct(m.coverage)} of the frame. It already sits on the skin line.`
    : `Skin found in ${pct(m.coverage)} of the frame. Turned ${Math.round(Math.abs(m.offset * auto))}° toward the skin line (${m.offset > 0 ? "less red" : "less yellow"}).`;
  return (
    <Section title="Skin" onReset={() => setParams({ skinProtect: 0, skinDeep: 0, skinLine: 0, skinRange: 0.5, skinWarmth: 0, skinAuto: 0, skinBright: 0, skinSat: 0, skinTint: 0 })} testId="grade-skin">
      <p className="text-xs leading-relaxed text-[var(--lab-muted)]">Keeps faces believable under any look. Protect finds the skin in the original and brings part of its colour back; the look keeps its light and mood.</p>
      <Slider label="Protect" min={0} max={1} value={params.skinProtect ?? 0} onChange={v => setParams({ skinProtect: v })} percent />
      <Slider label="Deep skin detail" min={0} max={1} value={params.skinDeep ?? 0} onChange={v => setParams({ skinDeep: v })} percent />
      <Slider label="Skin line" min={0} max={1} value={params.skinLine ?? 0} onChange={v => setParams({ skinLine: v })} percent />
      <Slider label="Hue range" min={0} max={1} defaultValue={0.5} value={params.skinRange ?? 0.5} onChange={v => setParams({ skinRange: v })} percent />
      <Slider label="Warmth" min={-1} max={1} value={params.skinWarmth ?? 0} onChange={v => setParams({ skinWarmth: v })} track="linear-gradient(90deg,#c46a7a,#9a9a9a,#d6a84a)" />
      <label className="-mx-2 flex min-h-11 cursor-pointer items-center justify-between gap-3 rounded-lg px-2 text-sm hover:bg-[var(--lab-raised)]">
        <span>Auto balance</span>
        <input type="checkbox" className="h-5 w-5 accent-[var(--lab-accent)]" checked={auto > 0} onChange={e => setParams({ skinAuto: e.target.checked ? 0.6 : 0 })} data-testid="skin-auto" />
      </label>
      {auto > 0 && <Slider label="Auto balance strength" min={0.05} max={1} defaultValue={0.6} value={auto} onChange={v => setParams({ skinAuto: v })} percent />}
      {status && <p className="text-xs leading-relaxed text-[var(--lab-muted)]" data-testid="skin-auto-status">{status}</p>}
      {skin && (
        <label className="-mx-2 flex min-h-11 cursor-pointer items-center justify-between gap-3 rounded-lg px-2 text-sm hover:bg-[var(--lab-raised)]">
          <span>Show skin mask</span>
          <input type="checkbox" className="h-5 w-5 accent-[var(--lab-accent)]" checked={skin.mask} onChange={e => skin.setMask(e.target.checked)} data-testid="skin-mask" />
        </label>
      )}
      <p className="text-xs leading-relaxed text-[var(--lab-muted)]">Skin line pulls skin-coloured hues together and tames over-saturated skin; Hue range sets how wide that band is and Warmth leans the target rosier or more golden. Deep skin detail stops a contrasty look from crushing darker skin more than lighter skin: skin keeps the look's light-skin brightness ratio, while blacks and everything else keep the look's contrast. Skin line, Hue range and Warmth are pure colour, so they go into LUT exports. Protect, Deep skin detail and Auto balance need to see where the faces are: they're in photo, video and before/after exports, not in .cube files.</p>
      <More label="Fine-tune">
        <Slider label="Skin brightness" min={-1} max={1} value={params.skinBright ?? 0} onChange={v => setParams({ skinBright: v })} />
        <Slider label="Skin saturation" min={-1} max={1} value={params.skinSat ?? 0} onChange={v => setParams({ skinSat: v })} />
        <Slider label="Skin tint" min={-1} max={1} value={params.skinTint ?? 0} onChange={v => setParams({ skinTint: v })} track="linear-gradient(90deg,#d6b24a,#9a9a9a,#c460a4)" />
        <p className="text-xs leading-relaxed text-[var(--lab-muted)]">Only skin tones move, softly masked. Tint: left toward golden, right toward rosy.</p>
      </More>
    </Section>
  );
}
const pct = (f: number) => (f < 0.01 ? "under 1%" : `${Math.round(f * 100)}%`);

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

export function ColourWheel({ label, wheel, onChange }: {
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
        <label className="-mr-2 flex min-h-11 cursor-pointer items-center gap-2 rounded-lg px-2 text-xs text-[var(--lab-muted)] hover:bg-[var(--lab-raised)]">
          <input type="checkbox" className="h-5 w-5 accent-[var(--lab-accent)]" checked={!!grade.skinSafe} onChange={e => setGrade({ skinSafe: e.target.checked })} />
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

// ---------- curves ----------

type Channel = keyof Curves;
const CHANNELS: { id: Channel; label: string; hue?: boolean; colour: string }[] = [
  { id: "master", label: "Master", colour: "#e4e4e7" },
  { id: "r", label: "Red", colour: "#ef5350" },
  { id: "g", label: "Green", colour: "#5cc56a" },
  { id: "b", label: "Blue", colour: "#5b8def" },
  { id: "hueSat", label: "Hue vs Sat", hue: true, colour: "#e4e4e7" },
  { id: "hueHue", label: "Hue vs Hue", hue: true, colour: "#e4e4e7" },
];
const DEFAULT_TONE: Pt[] = [[0, 0], [1, 1]];
/** Hue curves start flat, anchored at the six colours, so a new point bends only its neighbourhood. */
const DEFAULT_HUE: Pt[] = [0, 1, 2, 3, 4, 5].map(i => [i / 6, 0.5] as Pt);

export function CurvesEditor({ curves, onChange, hist, tall }: {
  curves?: Curves; onChange: (c: Curves) => void;
  /** Histogram of the current picture (per channel), drawn behind tone curves. */
  hist?: { r: Float32Array; g: Float32Array; b: Float32Array; l: Float32Array } | null;
  /** Taller canvas (Develop's Grade tab). */
  tall?: boolean;
}) {
  const [ch, setCh] = useState<Channel>("master");
  const info = CHANNELS.find(c => c.id === ch)!;
  const pts: Pt[] = curves?.[ch] ?? (info.hue ? DEFAULT_HUE : DEFAULT_TONE);
  const canvas = useRef<HTMLCanvasElement>(null);
  const drag = useRef<number | null>(null);
  const lastTap = useRef({ t: 0, i: -1 });

  const write = (next: Pt[]) => onChange({ ...(curves ?? {}), [ch]: next });

  // Draw
  useEffect(() => {
    const el = canvas.current; if (!el) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1), W = el.clientWidth, H = el.clientHeight;
    el.width = W * dpr; el.height = H * dpr;
    const c = el.getContext("2d")!; c.scale(dpr, dpr); c.clearRect(0, 0, W, H);
    if (info.hue) {
      const gr = c.createLinearGradient(0, 0, W, 0);
      ["#e04848", "#d8c040", "#40c050", "#40c0c8", "#4060e0", "#c048c0", "#e04848"].forEach((col, i, a) => gr.addColorStop(i / (a.length - 1), col));
      c.globalAlpha = 0.18; c.fillStyle = gr; c.fillRect(0, 0, W, H); c.globalAlpha = 1;
    }
    if (hist && !info.hue) {
      const a = ch === "r" ? hist.r : ch === "g" ? hist.g : ch === "b" ? hist.b : hist.l;
      c.beginPath(); c.moveTo(0, H);
      a.forEach((v, i) => c.lineTo((i / (a.length - 1)) * W, H - v * H * 0.92));
      c.lineTo(W, H); c.closePath();
      c.fillStyle = ch === "master" ? "rgba(255,247,238,0.10)" : info.colour + "2A"; c.fill();
    }
    c.strokeStyle = "rgba(255,255,255,0.08)"; c.lineWidth = 1;
    for (let i = 1; i < 4; i++) { c.beginPath(); c.moveTo((W * i) / 4, 0); c.lineTo((W * i) / 4, H); c.moveTo(0, (H * i) / 4); c.lineTo(W, (H * i) / 4); c.stroke(); }
    c.strokeStyle = "rgba(255,255,255,0.18)"; c.beginPath();
    if (info.hue) { c.moveTo(0, H / 2); c.lineTo(W, H / 2); } else { c.moveTo(0, H); c.lineTo(W, 0); }
    c.stroke();
    const f = pts.length ? curveFunction(pts, !!info.hue) : (info.hue ? () => 0.5 : (x: number) => x);
    c.strokeStyle = info.colour; c.lineWidth = 2; c.beginPath();
    for (let i = 0; i <= 200; i++) { const x = i / 200, y = Math.max(0, Math.min(1, f(x))); const px = x * W, py = (1 - y) * H; if (i) c.lineTo(px, py); else c.moveTo(px, py); }
    c.stroke();
    for (const p of pts) { c.fillStyle = "#0f0f10"; c.strokeStyle = info.colour; c.lineWidth = 2; c.beginPath(); c.arc(p[0] * W, (1 - p[1]) * H, 6, 0, Math.PI * 2); c.fill(); c.stroke(); }
  }, [pts, ch, info, hist]);

  const toUnit = (e: React.PointerEvent): Pt => {
    const r = canvas.current!.getBoundingClientRect();
    return [Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)), Math.max(0, Math.min(1, 1 - (e.clientY - r.top) / r.height))];
  };
  const hit = (u: Pt) => {
    const r = canvas.current!.getBoundingClientRect();
    let best = -1, bd = 22;
    pts.forEach((p, i) => { const d = Math.hypot((p[0] - u[0]) * r.width, (p[1] - u[1]) * r.height); if (d < bd) { bd = d; best = i; } });
    return best;
  };
  const isEnd = (i: number) => !info.hue && (i === 0 || i === pts.length - 1) && (pts[i][0] === 0 || pts[i][0] === 1);

  return (
    <div className="grid gap-3" data-testid="curves-editor">
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Curve">
        {CHANNELS.map(c => <Chip key={c.id} on={ch === c.id} onClick={() => setCh(c.id)}>{c.label}</Chip>)}
      </div>
      <canvas
        ref={canvas}
        className={`${tall ? "h-[260px]" : "h-[220px]"} w-full touch-none rounded-[12px] border border-[var(--lab-line)] bg-black/30`}
        role="img"
        aria-label={`${info.label} curve. Tap to add a point, drag to move, double-tap a point to remove it.`}
        data-testid="curves-canvas"
        onPointerDown={e => {
          (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
          const u = toUnit(e); let i = hit(u);
          const now = Date.now();
          if (i >= 0 && lastTap.current.i === i && now - lastTap.current.t < 320 && !isEnd(i)) {
            write(pts.filter((_, k) => k !== i)); drag.current = null; lastTap.current = { t: 0, i: -1 }; return;
          }
          lastTap.current = { t: now, i };
          if (i < 0) {
            const base: Pt[] = pts;
            const next = [...base, u].sort((a, b) => a[0] - b[0]);
            i = next.findIndex(p => p === u);
            write(next);
          }
          drag.current = i;
        }}
        onPointerMove={e => {
          const i = drag.current; if (i === null || !e.buttons) return;
          const u = toUnit(e);
          const next = pts.map(p => [p[0], p[1]] as Pt);
          if (!next[i]) return;
          if (isEnd(i)) next[i] = [next[i][0], u[1]];
          else {
            const lo = !info.hue && i > 0 ? next[i - 1][0] + 0.01 : 0, hi = !info.hue && i < next.length - 1 ? next[i + 1][0] - 0.01 : 1;
            next[i] = [Math.max(lo, Math.min(hi, u[0])), u[1]];
          }
          write(next);
        }}
        onPointerUp={() => { drag.current = null; }}
      />
      <div className="flex items-center justify-between text-xs text-[var(--lab-muted)]">
        <span>{info.hue ? "Middle line = no change. Up: more saturation / hue shifts forward." : "Tap to add a point, drag to shape, double-tap to remove."}</span>
        <button type="button" onClick={() => { const n = { ...(curves ?? {}) }; delete n[ch]; onChange(n); }}
          className="min-h-9 rounded-full px-2 hover:bg-[var(--lab-raised)] hover:text-[var(--lab-fg)]">Reset {info.label}</button>
      </div>
    </div>
  );
}
