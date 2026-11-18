import { useRef, useState } from "react";
import { Link } from "wouter";
import { ArrowLeftRight } from "lucide-react";
import { SAMPLES, useRender, useSample, type SampleKey } from "./samples";
import { LandingSections } from "./LandingSections";
import { useDarkStatusBar } from "@/lib/native/statusbar";
import { SUPPORTED_APPS, SUPPORTED_APP_COUNT } from "@/lib/supportedApps";

/** The contact sheet: one frame of the founder's, through six stocks. */
const SHEET: [string, string, string][] = [
  ["kinora-k1", "K-1", "Kinora Print"], ["film-160s", "P-160S", "Portrait"], ["film-500t", "N-500T", "Night cine"],
  ["film-g200", "G-200", "Golden"], ["film-e100", "E-100", "Slide"], ["film-v50", "V-50", "Vivid"],
];
const PICK = 1; // the grease-pencil circle

/**
 * The Darkroom landing. A full-bleed frame you develop with your thumb, then a
 * contact sheet, then the long story (LandingSections). Every picture is
 * rendered on the visitor's device by the engine; the photos are Kinora's own.
 */
export function DarkroomLanding({ onStart, onOpenApp, signIn = true }: { onStart: () => void; onOpenApp: () => void; signIn?: boolean }) {
  useDarkStatusBar();
  return (
    <div className="kob kob-landing" data-testid="darkroom-landing">
      <div className="kob-field is-dark" aria-hidden="true" />

      <section className="kl-hero" aria-labelledby="kl-h1">
        <BeforeAfter sample="towerHq" look="film-500t" code="N-500T" graded="/media/landing/tokyo-tower-a-n500t-2400.webp" start={58} bleed label="Tokyo Tower at night: the original, and developed in N-500T Night Cine" />
        <span className="kl-rebate" aria-hidden="true">KINORA ▸ N-500T ▸ 12 ▸ 12A ▸ SAFETY FILM ▸ 13</span>

        <header className="kl-top">
          <span className="dk-wordmark kob-wm" aria-label="Kinora film lab">KINORA<span>film lab</span></span>
          <span className="flex items-center gap-2">
            {signIn && <Link href="/auth" className="kob-btn is-glass is-sm" data-testid="landing-login">Log in</Link>}
            <button type="button" className="kob-btn is-glass is-sm" onClick={onOpenApp} data-testid="landing-open-app">Open app</button>
          </span>
        </header>

        <div className="kl-copy">
          <p className="kl-frame dk-code" aria-label="Frame 12A, Tokyo, f/2.8, 1/30 second, ISO 6400">FR 12A · TOKYO · ƒ2.8 · 1/30 · ISO 6400</p>
          <h1 id="kl-h1" className="dk-serif kl-h1">A film lab in your <em>phone.</em></h1>
          <p className="kl-lede">Drag across the picture to develop it.</p>
          <button type="button" className="kob-btn is-amber kl-cta" onClick={onStart} data-testid="landing-start">Start developing</button>
        </div>
      </section>

      <div className="kob-scroll kl-body">
        <section className="kl-sheet" aria-labelledby="kl-sheet-h">
          <h2 id="kl-sheet-h" className="dk-serif kl-h2">One frame. <em>Every stock.</em></h2>
          <p className="kl-p">Not a filter on top. Each look is a modelled negative and print, rendered by Kinora&rsquo;s engine.</p>
          <div className="kl-strip" role="list">
            {SHEET.map(([look, code, name], i) => <SheetFrame key={look} look={look} code={code} name={name} n={14 + i} pick={i === PICK} />)}
          </div>
        </section>

        <section className="kl-editors" aria-labelledby="kl-ed-h">
          <h2 id="kl-ed-h" className="dk-serif kl-h2">Then take it <em>to your editor.</em></h2>
          <p className="kl-p">The same look, baked into one LUT or a Lightroom profile. Photos, video, log footage.</p>
          <ul className="kl-lcds" aria-label="Export targets">
            {[["CAPCUT", "REC.709"], ["RESOLVE", "65³"], ["APPLE LOG", "IPHONE"], ["D-LOG M", "DJI"], ["S-LOG3", "SONY"], ["LIGHTROOM", "PROFILE"], [".CUBE", ".3DL"]].map(([a, b]) => (
              <li key={a} className="dk-lcd"><b>{a}</b><i>{b}</i></li>
            ))}
          </ul>
          <div className="kl-works" aria-labelledby="kl-works-h" data-testid="landing-works-with">
            <h3 id="kl-works-h" className="dk-code">WORKS WITH {SUPPORTED_APP_COUNT}+ APPS · NO PLUGINS</h3>
            {SUPPORTED_APPS.map(g => (
              <div key={g.title} className="kl-works-row">
                <p className="kl-works-t">{g.title} <span>{g.file}</span></p>
                <ul aria-label={g.title}>{g.apps.map(a => <li key={a}>{a}</li>)}</ul>
              </div>
            ))}
            <Link href="/resources/install-luts" className="kl-works-link">How to install, app by app ›</Link>
          </div>
          <p className="kl-p">Or give Look Lab a still you love, and it builds a look of your own.</p>
        </section>

        <LandingSections />

        <section className="kob-close" aria-labelledby="kob-close">
          <p className="dk-code kl-frame">KINORA · ROLL 01 · 36 EXP</p>
          <h2 id="kob-close" className="dk-serif kl-h2">Load a roll.</h2>
          <p className="kl-p">Develop runs on your device. Photos never upload, and you don't need an account to start.</p>
          <button type="button" className="kob-btn is-amber kob-cta kob-cta-end" onClick={onStart}>Start developing</button>
        </section>
        <p className="dk-fine kob-foot">
          Photos stay on your device. <Link href="/welcome" className="underline">How Kinora works</Link> · <Link href="/upgrade" className="underline">Plans</Link> · <Link href="/privacy" className="underline">Privacy</Link>
        </p>
      </div>
    </div>
  );
}

/** Pre-rendered by the engine at full size (scripts/landing/render-tokyo.ts), so the sheet is sharp and instant. */
function SheetFrame({ look, code, name, n, pick }: { look: string; code: string; name: string; n: number; pick: boolean }) {
  const url = `/media/landing/tokyo-street-b-${look}-1280.webp`;
  return (
    <figure className={`kl-fr${pick ? " is-pick" : ""}`} role="listitem">
      <span className="kl-fr-img"><img src={url} alt={`${SAMPLES.street.alt}, in ${code} ${name}`} loading="lazy" decoding="async" /></span>
      <figcaption><b>{n}</b><span>{code}</span><em>{name}</em></figcaption>
    </figure>
  );
}

/** Drag between the original and the engine's render of it. */
export function BeforeAfter({ sample, look, code, label, edge = 720, start = 42, bleed = false, graded }: { sample: SampleKey; look: string; code: string; label: string; edge?: number; start?: number; bleed?: boolean; graded?: string }) {
  // `graded`: a full-size engine render made ahead of time; otherwise render live here.
  const px = useSample(graded ? null : SAMPLES[sample].src, edge);
  const live = useRender(px, graded ? null : look);
  const url = graded ?? live;
  const [v, setV] = useState(start);
  // Pointer drag on the whole frame. touch-action: pan-y leaves vertical swipes to the page,
  // so a full-screen frame still scrolls; the range input below is for keyboards and screen readers.
  const drag = useRef(false);
  const at = (e: React.PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    setV(Math.round(Math.min(100, Math.max(0, ((e.clientX - r.left) / r.width) * 100))));
  };
  return (
    <div
      className={`kob-ba${bleed ? " is-bleed" : ""}`}
      style={{ "--v": `${v}%` } as React.CSSProperties}
      onPointerDown={(e) => { if ((e.target as HTMLElement).closest("a,button")) return; drag.current = true; at(e); }}
      onPointerMove={(e) => { if (drag.current) at(e); }}
      onPointerUp={() => { drag.current = false; }}
      onPointerCancel={() => { drag.current = false; }}
      onPointerLeave={() => { drag.current = false; }}
    >
      <img className="kob-ba-raw" src={SAMPLES[sample].src} alt="" draggable={false} fetchPriority={bleed ? "high" : undefined} />
      {url ? <img className="kob-ba-g" src={url} alt={label} draggable={false} /> : <i className="kob-ba-g kob-dev" aria-hidden="true" />}
      <span className="dk-code kob-ba-tag is-l">Original</span><span className="dk-code kob-ba-tag is-r">{code}</span>
      <span className="kob-ba-line"><span className="kob-ba-knob"><ArrowLeftRight aria-hidden /></span></span>
      <input type="range" min={0} max={100} value={v} onChange={e => setV(Number(e.target.value))} aria-label={`Compare the original with the ${code} render`} />
    </div>
  );
}
