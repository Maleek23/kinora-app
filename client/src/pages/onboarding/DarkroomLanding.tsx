import { useState } from "react";
import { Link } from "wouter";
import { ArrowLeftRight } from "lucide-react";
import { SAMPLES, useRender, useSample, type SampleKey } from "./samples";
import { LandingSections } from "./LandingSections";
import { useDarkStatusBar } from "@/lib/native/statusbar";

/** Proof strip: six samples, six looks, each rendered here by the engine. */
const STRIP: [SampleKey, string, string][] = [
  ["tallinn", "film-500t", "N-500T"], ["dunes", "film-g200", "G-200"], ["closeup", "film-160s", "P-160S"],
  ["drone", "film-m400", "M-400"], ["canal", "film-h400", "H-400"], ["lamp", "film-v50", "V-50"],
];

/**
 * The Darkroom landing (docs/design/prototype: Landing). One design for every
 * screen: a single column on phones, a two-column hero from 900px. Used as the
 * signed-out front page and as the first screen of onboarding.
 */
export function DarkroomLanding({ onStart, onOpenApp, signIn = true }: { onStart: () => void; onOpenApp: () => void; signIn?: boolean }) {
  useDarkStatusBar();
  return (
    <div className="kob kob-landing" data-testid="darkroom-landing">
      <div className="kob-field is-dusk" aria-hidden="true" />
      <div className="kob-scroll">
        <header className="kob-hrow">
          <span className="dk-wordmark kob-wm" aria-label="Kinora film lab">KINORA<span>film lab</span></span>
          <span className="flex items-center gap-2">
            {signIn && <Link href="/auth" className="kob-btn is-glass is-sm" data-testid="landing-login">Log in</Link>}
            <button type="button" className="kob-btn is-glass is-sm" onClick={onOpenApp} data-testid="landing-open-app">Open app</button>
          </span>
        </header>

        <section className="kob-hero">
          <div className="kob-hero-t">
            <p className="dk-eyebrow-c">Film emulation · LUTs · your photos and video</p>
            <h1 className="dk-serif kob-h1">A film lab in your <em>phone.</em></h1>
            <p className="kob-lede">Film looks modelled on real stocks, rendered by Kinora's engine. Drag to develop.</p>
            <button type="button" className="kob-btn is-amber kob-cta is-wide-only" onClick={onStart} data-testid="landing-start">Start developing</button>
          </div>
          <BeforeAfter sample="dunes" look="film-g200" code="G-200" label="Dunes at dusk, original and the G-200 Golden render" />
          <button type="button" className="kob-btn is-amber kob-cta is-narrow-only" onClick={onStart} data-testid="landing-start-2">Start developing</button>
        </section>

        <section className="kob-proofs">
          <div className="kob-proof dk-glass">
            <span className="kob-proof-n">01</span>
            <div>
              <b>Rendered, not filtered</b>
              <span>Every preview is a render from the Kinora film engine: a modelled negative and print.</span>
              <div className="kob-strip">{STRIP.map(([s, l, c]) => <StripTile key={l} sample={s} look={l} code={c} />)}</div>
            </div>
          </div>
          <div className="kob-proof dk-glass">
            <span className="kob-proof-n">02</span>
            <div>
              <b>Take the look to your editor</b>
              <span>Export the LUT for CapCut, DaVinci Resolve, Apple Log, DJI D-Log M, S-Log3 or DWG.</span>
              <div className="kob-luts">
                <span className="dk-lcd"><b>.CUBE</b><i>33³</i></span><span className="dk-lcd"><b>CAPCUT</b></span>
                <span className="dk-lcd"><b>RESOLVE</b><i>65³</i></span><span className="dk-lcd"><b>APPLE LOG</b></span>
              </div>
            </div>
          </div>
          <div className="kob-proof dk-glass">
            <span className="kob-proof-n">03</span>
            <div>
              <b>Make a look of your own</b>
              <span>Give Look Lab a still you love; it builds a look you can use on your photos and export as a LUT.</span>
              <div className="kob-strip is-two"><StripTile sample="bridge" look="film-e100" code="E-100" /><StripTile sample="trio" look="kinora-k1" code="K-1" /></div>
            </div>
          </div>
        </section>

        <LandingSections />

        <section className="kob-close dk-glass" aria-labelledby="kob-close">
          <p className="dk-eyebrow-c">KINORA · ROLL 01 · 36 EXP</p>
          <h2 id="kob-close" className="dk-serif kob-h2">Load a roll.</h2>
          <p className="kob-p">Develop runs in your browser. Photos stay on your device, and you don't need an account to start.</p>
          <button type="button" className="kob-btn is-amber kob-cta kob-cta-end" onClick={onStart}>Start developing</button>
        </section>
        <p className="dk-fine kob-foot">
          Photos stay on your device. <Link href="/welcome" className="underline">How Kinora works</Link> · <Link href="/upgrade" className="underline">Plans</Link> · <Link href="/privacy" className="underline">Privacy</Link>
        </p>
      </div>
    </div>
  );
}

function StripTile({ sample, look, code }: { sample: SampleKey; look: string; code: string }) {
  const px = useSample(SAMPLES[sample].src, 220);
  const url = useRender(px, look);
  return <span className="kob-tile">{url ? <img src={url} alt={`${SAMPLES[sample].alt}, ${code}`} /> : <i className="kob-dev" aria-hidden="true" />}<em>{code}</em></span>;
}

/** Drag between the original and the engine's render of it. */
export function BeforeAfter({ sample, look, code, label, edge = 720 }: { sample: SampleKey; look: string; code: string; label: string; edge?: number }) {
  const px = useSample(SAMPLES[sample].src, edge);
  const url = useRender(px, look);
  const [v, setV] = useState(42);
  return (
    <div className="kob-ba" style={{ "--v": `${v}%` } as React.CSSProperties}>
      <img className="kob-ba-raw" src={SAMPLES[sample].src} alt="" draggable={false} />
      {url ? <img className="kob-ba-g" src={url} alt={label} draggable={false} /> : <i className="kob-ba-g kob-dev" aria-hidden="true" />}
      <span className="dk-code kob-ba-tag is-l">Original</span><span className="dk-code kob-ba-tag is-r">{code}</span>
      <span className="kob-ba-line"><span className="kob-ba-knob"><ArrowLeftRight aria-hidden /></span></span>
      <input type="range" min={0} max={100} value={v} onChange={e => setV(Number(e.target.value))} aria-label={`Compare the original with the ${code} render`} />
    </div>
  );
}
