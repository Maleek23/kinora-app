import { useEffect, useState } from "react";
import { ChevronDown } from "lucide-react";
import { soundPrefs, cue, type SoundMode } from "@/lib/sound";
import { MODES, SKINS, useTheme, type A11yPrefs, type Skin } from "./ThemeProvider";
import { haptic } from "@/lib/motion";

/**
 * Appearance controls shared by Me, Settings and onboarding: the skin, the
 * mode (System / Light / Dark / OLED) and the accessibility switches. Every
 * choice is saved on this device and applied before the next first paint.
 */

const tick = () => haptic(4);

/** Small chips with a split swatch, as on the prototype's Style card. */
export function SkinChips() {
  const { skin, setSkin } = useTheme();
  return (
    <div className="sk-chips" role="radiogroup" aria-label="Skin">
      {SKINS.map((s) => (
        <button key={s.id} type="button" role="radio" aria-checked={skin === s.id} aria-label={s.name} className="sk-chip" onClick={() => { setSkin(s.id); tick(); }} data-testid={`skin-${s.id}`}>
          <span className={`sk-sw is-${s.id}`} aria-hidden="true" />{s.short}
        </button>
      ))}
    </div>
  );
}

/** Three preview cards, each drawn in its own skin (onboarding and Settings). */
export function SkinPicks({ onPick }: { onPick?: (s: Skin) => void }) {
  const { skin, setSkin } = useTheme();
  return (
    <div className="sk-picks" role="radiogroup" aria-label="Pick your style">
      {SKINS.map((s) => (
        <button key={s.id} type="button" role="radio" aria-checked={skin === s.id} className="sk-pick dk-glass" onClick={() => { setSkin(s.id); tick(); onPick?.(s.id); }} data-testid={`skin-pick-${s.id}`}>
          <span className={`sk-prev is-${s.id}`} aria-hidden="true">
            <span className="t">Darkroom</span><i className="ph" /><i className="b" /><i className="a" />
          </span>
          <b>{s.name}</b><small>{s.note}</small>
        </button>
      ))}
    </div>
  );
}

/** System / Light / Dark / OLED with the sliding indicator. */
export function ModeSeg() {
  const { mode, setMode } = useTheme();
  const i = Math.max(0, MODES.findIndex((m) => m.id === mode));
  return (
    <div className="dk-seg sk-mode" role="radiogroup" aria-label="Mode" style={{ "--n": MODES.length, "--i": i } as React.CSSProperties}>
      <span className="dk-seg-i" aria-hidden="true" />
      {MODES.map((m) => (
        <button key={m.id} type="button" role="radio" aria-checked={mode === m.id} onClick={() => { setMode(m.id); tick(); }} data-testid={`me-theme-${m.id}`}>
          {m.label}
        </button>
      ))}
    </div>
  );
}

const A11Y: [keyof A11yPrefs, string, string][] = [
  ["contrast", "High contrast", "Stronger text and outlines"],
  ["transparency", "Reduce transparency", "Frosted glass becomes solid"],
  ["largeText", "Larger text", "Everything at 115%"],
  ["reduceMotion", "Reduce motion", "Also follows your device setting"],
];

export function A11ySwitches() {
  const { a11y, setA11y } = useTheme();
  return (
    <div role="group" aria-label="Accessibility">
      {A11Y.map(([k, title, sub]) => (
        <div key={k} className="sk-sw-row">
          <span><b id={`sk-${k}`}>{title}</b><small>{sub}</small></span>
          <button type="button" role="switch" aria-checked={a11y[k]} aria-labelledby={`sk-${k}`} className="sk-switch" onClick={() => { setA11y(k, !a11y[k]); tick(); }} data-testid={`a11y-${k}`} />
        </div>
      ))}
    </div>
  );
}

const SOUNDS: [SoundMode, string][] = [["off", "Off"], ["haptics", "Haptics"], ["quiet", "Quiet"], ["normal", "Normal"]];

/** Shutter sounds and haptics: one setting for the whole app (lib/sound.ts). */
export function SoundSeg() {
  const [m, setM] = useState<SoundMode>(soundPrefs.get);
  useEffect(() => soundPrefs.subscribe(setM), []);
  const i = Math.max(0, SOUNDS.findIndex(([k]) => k === m));
  return (
    <div className="sk-sound">
      <span className="sk-sw-row-t"><b id="sk-sound">Sounds &amp; haptics</b><small>Shutter, film advance and dial clicks. The silent switch mutes sound.</small></span>
      <div className="dk-seg" role="radiogroup" aria-labelledby="sk-sound" style={{ "--n": SOUNDS.length, "--i": i } as React.CSSProperties}>
        <span className="dk-seg-i" aria-hidden="true" />
        {SOUNDS.map(([k, label]) => (
          <button key={k} type="button" role="radio" aria-checked={m === k} onClick={() => { soundPrefs.set(k); cue("shutter", k); }} data-testid={`sound-${k}`}>{label}</button>
        ))}
      </div>
    </div>
  );
}

/** The whole Style card: skin, mode, and accessibility folded underneath. */
export function StyleCard({ more }: { more?: React.ReactNode }) {
  const { skin } = useTheme();
  const name = SKINS.find((s) => s.id === skin)?.name ?? "Safelight";
  return (
    <section className="me-style dk-glass" aria-labelledby="me-style">
      <div className="me-style-h">
        <span><span id="me-style" className="dk-eyebrow-c">Style</span><b className="dk-serif">{name}</b></span>
        <SkinChips />
      </div>
      <ModeSeg />
      <p className="dk-fine">{skin === "red" ? "Darkroom Red keeps photos in colour and turns the rest of the screen red, to protect night vision." : "OLED is dark mode on true black, for OLED phones."}</p>
      <details className="sk-acc">
        <summary>Accessibility, sounds &amp; haptics <ChevronDown aria-hidden /></summary>
        <A11ySwitches />
        <SoundSeg />
      </details>
      {more}
    </section>
  );
}
