import { useState } from "react";
import { Link } from "wouter";
import { CAMERAS, COUNTS, EXPORTS, FAMILIES, RAWPIXLS_URL, RAW_FRAMES, ROUND_TRIP } from "@/pages/info/landing-data";
import { BeforeAfter } from "./DarkroomLanding";
import { SAMPLES, useRender, useSample, type SampleKey } from "./samples";

/**
 * "What Kinora does": the long-form story from the old landing (/welcome),
 * retold in the Darkroom design. Counts and tables come from the same data
 * file (checked by scripts/landing/check-counts.ts); every picture is a live
 * engine render of one of Kinora's sample originals.
 */
export function LandingSections() {
  return (
    <div className="kob-secs">
      <Film />
      <Raw />
      <Looks />
      <Shoot />
      <Workflow />
      <Measured />
    </div>
  );
}

function Head({ n, kicker, title, children }: { n: string; kicker: string; title: React.ReactNode; children?: React.ReactNode }) {
  return (
    <header className="kob-sec-h">
      <p className="dk-eyebrow-c"><span className="kob-proof-n">{n}</span> · {kicker}</p>
      <h2 className="dk-serif kob-h2">{title}</h2>
      {children && <p className="kob-p">{children}</p>}
    </header>
  );
}

function Film() {
  const steps: [string, string][] = [
    ["Light", "The scene, in linear light, before any phone or camera processing."],
    ["Negative", "Each layer of the stock sees its own colours and builds density with exposure, from the datasheet."],
    ["Print", `Printed through one of ${COUNTS.prints} print stocks, or scanned like a lab would.`],
    ["Screen", "Timed on a grey card so mid grey stays put, then shown on your display."],
  ];
  return (
    <section className="kob-sec" aria-labelledby="kob-film">
      <Head n="04" kicker="Film" title={<span id="kob-film">Built on measured film, not on a filter.</span>}>
        Any of {COUNTS.negatives} negatives, through any of {COUNTS.prints} prints. Push or pull the development, flash the print, change the printer lights: the picture re-develops.
      </Head>
      <ol className="kob-pipe">
        {steps.map(([t, d], i) => (
          <li key={t} className="dk-glass"><span className="dk-lcd"><b>{String(i + 1).padStart(2, "0")}</b></span><b>{t}</b><span>{d}</span></li>
        ))}
      </ol>
      <p className="kob-more"><Link href="/welcome#film" className="kob-link">Follow one pixel through it, live ›</Link><Link href="/technical" className="kob-link">How the model works ›</Link></p>
    </section>
  );
}

function Raw() {
  const frames = RAW_FRAMES.filter((f) => f.id in SAMPLES);
  const [i, setI] = useState(0);
  const f = frames[i];
  return (
    <section className="kob-sec" aria-labelledby="kob-raw">
      <Head n="05" kicker="RAW" title={<span id="kob-raw">RAW in, film out.</span>}>
        Real RAW files, decoded by Kinora's own DNG reader. Left: a straight development. Right: a film look, rendered here by the engine.
      </Head>
      <div className="kob-chiprow" role="radiogroup" aria-label="RAW sample">
        {frames.map((r, k) => (
          <button key={r.id} type="button" role="radio" aria-checked={k === i} className="dk-chip kob-chip" onClick={() => setI(k)}>{r.label}</button>
        ))}
      </div>
      <div className="kob-raw">
        <BeforeAfter key={f.id} sample={f.id as SampleKey} look={f.look} code={f.lookName} label={`${f.alt}: original and ${f.lookName}`} edge={900} />
        <p className="dk-fine">{f.camera} · {f.lookName}. {f.note} RAW files from <a href={RAWPIXLS_URL} target="_blank" rel="noopener noreferrer" className="underline">raw.pixls.us</a> (CC0).</p>
      </div>
    </section>
  );
}

const LOOK_TILES: [SampleKey, string, string][] = [
  ["drone", "style-teal-orange", "Teal & Orange"], ["dunes", "style-golden-hour", "Golden Hour"], ["cellar", "style-lith", "Lith Print"],
  ["closeup", "film-inst", "I-1000 Instant"], ["canal", "style-day-night", "Day for Night"], ["lamp", "style-sodium", "Sodium Street"],
  ["trio", "style-vhs", "VHS Tape"], ["bridge", "style-airy-japanese", "Airy Japanese"],
];

function Looks() {
  return (
    <section className="kob-sec" aria-labelledby="kob-looks">
      <Head n="06" kicker="Looks" title={<span id="kob-looks">{COUNTS.styles} styles in {COUNTS.families} families, built on {COUNTS.filmStocks} film stocks.</span>}>
        Each style is a recipe: a film base, a colourist's grade, texture and lens. Pick one and every part stays editable in Develop.
      </Head>
      <div className="kob-looks">
        {LOOK_TILES.map(([s, id, name]) => <LookCard key={id} sample={s} look={id} name={name} />)}
      </div>
      <ul className="kob-fams" aria-label="Style families">
        {FAMILIES.map(([f, n]) => <li key={f} className="dk-glass"><span>{f}</span><b>{n}</b></li>)}
      </ul>
      <p className="kob-more"><Link href="/looks" className="kob-link">Browse all looks ›</Link></p>
    </section>
  );
}

function LookCard({ sample, look, name }: { sample: SampleKey; look: string; name: string }) {
  const px = useSample(SAMPLES[sample].src, 300);
  const url = useRender(px, look);
  return (
    <Link href="/looks" className="kob-lcard">
      <span className="kob-lcard-f">{url ? <img src={url} alt={`${SAMPLES[sample].alt}, ${name}`} /> : <i className="kob-dev" aria-hidden="true" />}</span>
      <b>{name}</b>
    </Link>
  );
}

function Shoot() {
  const modes: [string, string][] = [
    ["Photo", "One look, live in the viewfinder. On iPhone each shot keeps its RAW, so Develop can re-develop it later."],
    ["Roll", "Load 24 or 36 frames of one stock. Choose See it after and you see nothing until the roll is done."],
    ["Reel", "Short clips become one film, with crossfades, an opening montage, dates and each clip's sound."],
  ];
  return (
    <section className="kob-sec" aria-labelledby="kob-shoot">
      <Head n="07" kicker="Shoot" title={<span id="kob-shoot">The look is in the viewfinder.</span>}>
        On iPhone and in the browser, Shoot puts the film look on the live picture. Turn the dial: it clicks from stock to stock under your thumb.
      </Head>
      <dl className="kob-dl">
        {modes.map(([k, v]) => <div key={k} className="dk-glass"><dt>{k}</dt><dd>{v}</dd></div>)}
      </dl>
    </section>
  );
}

function Workflow() {
  return (
    <section className="kob-sec" aria-labelledby="kob-work">
      <Head n="08" kicker="Workflow" title={<span id="kob-work">Log in, film out. In the editor you already use.</span>} />
      <div className="kob-cols">
        <div className="kob-col dk-glass">
          <h3>Cameras</h3>
          <p>Kinora reads {COUNTS.cameraInputs} log formats: each maker's published curve and gamut, developed through film.</p>
          <dl className="kob-spec">{CAMERAS.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
        </div>
        <div className="kob-col dk-glass">
          <h3>Exports</h3>
          <p>Colour bakes into one 3D LUT, so the preview, the files and every app agree.</p>
          <dl className="kob-spec">{EXPORTS.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
        </div>
      </div>
      <p className="kob-more"><Link href="/guides" className="kob-link">Editor guides ›</Link></p>
    </section>
  );
}

function Measured() {
  return (
    <section className="kob-sec" aria-labelledby="kob-meas">
      <Head n="09" kicker="Measured" title={<span id="kob-meas">Measured, not guessed.</span>}>
        The validation kit runs an 81-patch chart through a Kinora LUT in your app and compares every patch with the engine. It passes at a mean ΔE00 of 1 or less, with no patch above 3.
      </Head>
      <div className="kob-table dk-glass">
        <table>
          <caption className="sr-only">Round-trip self-test results</caption>
          <thead><tr><th scope="col">Case</th><th scope="col">Mean</th><th scope="col">Max</th><th scope="col"><span className="sr-only">Result</span></th></tr></thead>
          <tbody>
            {ROUND_TRIP.map((r) => (
              <tr key={r.case}><th scope="row">{r.case}</th><td>{r.mean}</td><td>{r.max || "–"}</td><td><span className={`dk-lcd kob-res${r.pass ? "" : " is-fail"}`}><b>{r.pass ? "PASS" : "FAIL"}</b></span></td></tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="dk-fine">The failures are on purpose: the checker names the mistake, such as a gamma 2.2 vs 2.4 mix-up.</p>
      <p className="kob-more"><Link href="/technical" className="kob-link">Technical notes ›</Link></p>
    </section>
  );
}
