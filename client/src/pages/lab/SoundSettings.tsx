import { useEffect, useRef, useState } from "react";
import { Vibrate, Volume1, Volume2, VolumeX } from "lucide-react";
import { SOUND_MODES, cue, soundPrefs, type SoundMode } from "@/lib/sound";

const LABEL: Record<SoundMode, { en: string; ja: string; note: string }> = {
  off: { en: "Off", ja: "オフ", note: "No sound, no vibration." },
  haptics: { en: "Haptics only", ja: "振動のみ", note: "Silent; a vibration where the phone supports it." },
  quiet: { en: "Quiet", ja: "静音", note: "A soft shutter click. The default." },
  normal: { en: "Normal", ja: "標準", note: "A fuller shutter, film advance and rewind." },
};
const ICON: Record<SoundMode, typeof Volume2> = { off: VolumeX, haptics: Vibrate, quiet: Volume1, normal: Volume2 };

/** The Shoot sound setting (shutter, advance, rewind, dial clicks), kept in sync across the app. */
export function useSoundMode(): [SoundMode, (m: SoundMode) => void] {
  const [mode, setMode] = useState<SoundMode>(soundPrefs.get);
  useEffect(() => soundPrefs.subscribe(setMode), []);
  return [mode, soundPrefs.set];
}

/** Camera top-bar button: one tap opens Off / Haptics only / Quiet / Normal; picking one plays it. */
export function SoundButton() {
  const [mode, setMode] = useSoundMode();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: PointerEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !ref.current?.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener("pointerdown", close); window.addEventListener("keydown", close);
    return () => { window.removeEventListener("pointerdown", close); window.removeEventListener("keydown", close); };
  }, [open]);
  const Icon = ICON[mode];
  return (
    <div ref={ref} className="relative">
      <button type="button" onClick={() => setOpen(o => !o)} aria-expanded={open} aria-haspopup="true" data-testid="sound-button"
        aria-label={`Sounds: ${LABEL[mode].en}`} className="flex h-11 w-11 items-center justify-center rounded-full hover:bg-white/10">
        <Icon className="h-4 w-4" />
      </button>
      {open && (
        <div className="absolute right-0 top-[52px] z-30 w-[264px] rounded-[16px] border border-white/10 bg-[#18181a] p-2 text-left shadow-[0_12px_40px_rgba(0,0,0,.5)]" data-testid="sound-settings">
          <p className="px-2 pb-1 pt-1 text-xs text-white/70">Shutter sounds<span lang="ja" className="ml-2 text-white/50">シャッター音</span></p>
          <div role="radiogroup" aria-label="Shutter sounds" className="flex flex-col">
            {SOUND_MODES.map(m => {
              const I = ICON[m], on = m === mode;
              return (
                <button key={m} type="button" role="radio" aria-checked={on} data-testid={`sound-mode-${m}`}
                  onClick={() => { setMode(m); cue("shutter", m); }}
                  className={`flex min-h-[48px] items-center gap-3 rounded-[12px] px-2 text-left ${on ? "bg-white text-black" : "hover:bg-white/10"}`}>
                  <I className="h-4 w-4 shrink-0" aria-hidden />
                  <span className="flex flex-col">
                    <span className="text-sm">{LABEL[m].en}<span lang="ja" className={`ml-2 text-xs ${on ? "text-black/60" : "text-white/55"}`}>{LABEL[m].ja}</span></span>
                    <span className={`text-[11px] ${on ? "text-black/65" : "text-white/60"}`}>{LABEL[m].note}</span>
                  </span>
                </button>
              );
            })}
          </div>
          <p className="px-2 pb-1 pt-2 text-[11px] text-white/55">Your phone's silent switch and volume apply too.</p>
        </div>
      )}
    </div>
  );
}
