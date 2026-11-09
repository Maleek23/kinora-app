import { Suspense, lazy, useCallback, useEffect, useState } from "react";
import { Link } from "wouter";
import { Footer } from "@/components/layout/Footer";
import {
  CAMERAS, COUNTS, EXPORTS, FAMILIES, LIBRARY, RAWPIXLS_URL, RAW_FRAMES, ROUND_TRIP, TOS_CREDIT, TOS_URL,
} from "./landing-data";
import { PHOTO_SOURCES, RAW_SOURCES } from "./landing-media";
import { Picture, largest, mediaEntry, sized } from "./landing/Picture";
import { Split } from "./landing/Split";
import { SectionNav } from "./landing/SectionNav";
import { ShootDial } from "./landing/ShootDial";
import { useNear, useReducedMotion } from "./landing/motion";
import { Waitlist } from "./landing/Waitlist";
import { track } from "@/lib/analytics";
import { useVariant } from "@/lib/experiments";
import { EXPERIMENT_COPY } from "@shared/experiments";

// The live parts carry the engine, so they load only as you get near them.
const Darkroom = lazy(() => import("./landing/Darkroom"));
const Pipeline = lazy(() => import("./landing/Pipeline"));
const FilmCharts = lazy(() => import("./landing/FilmCharts"));

function WhenNear({ children, poster, className }: { children: React.ReactNode; poster: React.ReactNode; className?: string }) {
  const [ref, near] = useNear<HTMLDivElement>("800px");
  return <div ref={ref} className={className}>{near ? <Suspense fallback={poster}>{children}</Suspense> : poster}</div>;
}

function Loading({ label, ratio = "4096 / 1714", src }: { label: string; ratio?: string; src?: string }) {
  return (
    <div className="kf-poster" style={{ aspectRatio: ratio }} role="status">
      {src && <img src={src} alt="" decoding="async" loading="lazy" />}
      <span className="kf-mono">{label}</span>
    </div>
  );
}

/** Film grain for hover states, generated once (no file to download). */
function useGrainTexture() {
  useEffect(() => {
    try {
      const c = document.createElement("canvas"); c.width = c.height = 160;
      const ctx = c.getContext("2d")!; const d = ctx.createImageData(160, 160);
      for (let i = 0; i < d.data.length; i += 4) { const v = 128 + (Math.random() - 0.5) * 255; d.data[i] = d.data[i + 1] = d.data[i + 2] = v; d.data[i + 3] = 34; }
      ctx.putImageData(d, 0, 0);
      document.documentElement.style.setProperty("--kf-noise", `url(${c.toDataURL()})`);
    } catch { /* no canvas: no hover grain */ }
  }, []);
}

const CHAPTERS = [
  { id: "film", label: "Film" },
  { id: "darkroom", label: "Darkroom" },
  { id: "datasheets", label: "Datasheets" },
  { id: "raw", label: "RAW" },
  { id: "looks", label: "Looks" },
  { id: "shoot", label: "Shoot" },
  { id: "workflow", label: "Workflow" },
  { id: "beta", label: "iPhone beta" },
];

function RawCompare() {
  const [k, setK] = useState(0);
  const r = RAW_FRAMES[k];
  const src = RAW_SOURCES[r.id as keyof typeof RAW_SOURCES];
  const loupe = useCallback(async () => {
    const shown = document.querySelector<HTMLImageElement>("#kf-raw-split .kf-split-after img");
    const load = (name: string) => { const i = new Image(); i.decoding = "async"; i.src = largest(name, shown?.currentSrc ?? ""); return i.decode().then(() => i); };
    const [before, after] = await Promise.all([load(`raw-${r.id}-before`), load(`raw-${r.id}-after`)]);
    return { before, after, w: after.naturalWidth, h: after.naturalHeight };
  }, [r.id]);
  const m = mediaEntry(`raw-${r.id}-after`);
  const ratio = m ? m.w / m.h : 3 / 2;
  const portrait = ratio < 1;
  return (
    <div className={"kf-raw" + (portrait ? " is-portrait" : "")}>
      <Split
        id="kf-raw-split"
        key={r.id}
        ratio={ratio}
        beforeLabel="RAW, Kinora Neutral"
        afterLabel={r.lookName}
        label={`${r.alt}. Left: the RAW file developed straight. Right: developed through ${r.lookName}.`}
        loupe={loupe}
        before={<Picture name={`raw-${r.id}-before`} alt="" sizes="(max-width: 1320px) 100vw, 1280px" />}
        after={<Picture name={`raw-${r.id}-after`} alt={`${r.alt}, developed from RAW through ${r.lookName}`} sizes="(max-width: 1320px) 100vw, 1280px" />}
      />
      <div className="kf-raw-side">
        <div className="kf-dark-frames" role="radiogroup" aria-label="RAW file">
          {RAW_FRAMES.map((f, j) => (
            <button key={f.id} type="button" role="radio" aria-checked={j === k} className="kf-chip" onClick={() => setK(j)} data-testid={`landing-raw-${f.id}`}>
              <span className="kf-mono" aria-hidden>DNG</span>{f.label}
            </button>
          ))}
        </div>
        <dl className="kf-spec">
          <div><dt>Camera</dt><dd>{r.camera}</dd></div>
          <div><dt>Look</dt><dd>{r.lookName}</dd></div>
          <div><dt>Licence</dt><dd><a href={src?.url ?? RAWPIXLS_URL} target="_blank" rel="noopener noreferrer">CC0, raw.pixls.us</a></dd></div>
        </dl>
        <p className="kf-dim">{r.note}</p>
      </div>
    </div>
  );
}

export default function Landing() {
  const reduce = useReducedMotion();
  // A/B experiments (shared/experiments.ts); the default variants are today's copy.
  const headline = useVariant("landing_headline");
  const cta = useVariant("landing_cta");
  useGrainTexture();
  useEffect(() => {
    document.title = "Kinora · film looks for photo and video";
    document.documentElement.classList.add("kf-page");
    track("landing_view");
    return () => { document.title = "Kinora"; document.documentElement.classList.remove("kf-page"); };
  }, []);

  const jump = (e: React.MouseEvent, id: string) => {
    e.preventDefault();
    const el = document.getElementById(id);
    if (!el) return;
    window.scrollTo({ top: el.getBoundingClientRect().top + window.scrollY - 104, behavior: reduce ? "auto" : "smooth" });
    (el.querySelector("h2") as HTMLElement | null)?.focus({ preventScroll: true });
  };

  return (
    <>
      <main id="main" className="kf">
        {/* ---------- hero: a full-bleed frame, headline on it ---------- */}
        <section className="kf-hero" id="kf-hero" aria-labelledby="kf-hero-title">
          <Picture
            name="hero"
            priority
            className="kf-hero-pic"
            sizes="100vw"
            alt="A woman in a lamp-lit room, developed through K-1 Kinora Print: warm lamps with a red halation rim, fine grain"
            art={{ name: "hero-tall", media: "(max-aspect-ratio: 4/5)", sizes: "100vw" }}
          />
          <div className="kf-hero-scrim" aria-hidden />
          <div className="kf-frame-lines" aria-hidden><i /><i /><i /><i /></div>
          <p className="kf-edge kf-edge-top kf-mono" aria-hidden><span>KINORA K-1</span><span>▸ 35</span><span>▸ FR 8785</span><span className="kf-edge-r">12A</span></p>
          <div className="kf-hero-copy">
            <p className="kf-eyebrow-hero kf-mono">For iPhone, DJI and RAW shooters<span className="kf-eyebrow-more"> · LUTs for Resolve and CapCut</span></p>
            <h1 id="kf-hero-title" data-variant={headline}>{EXPERIMENT_COPY.landing_headline[headline]}</h1>
            <p className="kf-lede">
              Kinora models how a negative takes in light and how a print gives it back, then runs that on your
              photos, your footage and your iPhone's viewfinder. Your editor gets the same look as a LUT.
            </p>
            <div className="kf-cta">
              <Link href="/develop" className="kf-btn" onClick={() => track("open_kinora_click")} data-testid="landing-open" data-variant={cta}>{EXPERIMENT_COPY.landing_cta[cta]}</Link>
              <a href="#beta" className="kf-btn-line" onClick={e => jump(e, "beta")} data-testid="landing-beta">Get the iPhone beta</a>
              <a href="#darkroom" className="kf-btn-quiet" onClick={e => jump(e, "darkroom")} data-testid="landing-how">
                Try it live <span aria-hidden>↓</span>
              </a>
            </div>
          </div>
          <p className="kf-hero-cap">
            <span className="kf-mono" aria-hidden>K-1 · 4K</span>
            <span>K-1 Kinora Print, straight from the engine. <a href={TOS_URL} target="_blank" rel="noopener noreferrer">Tears of Steel</a>, CC BY 3.0.</span>
          </p>
        </section>

        <SectionNav items={CHAPTERS} after="kf-hero" />

        {/* ---------- how film happens ---------- */}
        <section className="kf-sec" id="film" aria-labelledby="kf-film-title">
          <div className="kf-wrap">
            <header className="kf-head">
              <p className="kf-kicker kf-mono" aria-hidden>01 · Film</p>
              <h2 id="kf-film-title" tabIndex={-1}>Follow one pixel from light to screen.</h2>
              <p className="kf-sub">
                Pick a point in the frame and step through what film does to it. Push the development or change
                the printer points, and the curves move and the picture re-develops.
              </p>
            </header>
            <WhenNear poster={<Loading label="Loading the engine" ratio="16 / 9" />}>
              <Pipeline />
            </WhenNear>
          </div>
        </section>

        {/* ---------- the live darkroom ---------- */}
        <section className="kf-sec" id="darkroom" aria-labelledby="kf-dark-title">
          <div className="kf-wrap">
            <header className="kf-head">
              <p className="kf-kicker kf-mono" aria-hidden>02 · Darkroom</p>
              <h2 id="kf-dark-title" tabIndex={-1}>Any of {COUNTS.negatives} negatives, through any of {COUNTS.prints} prints.</h2>
              <p className="kf-sub">
                This is Kinora's engine running in your browser on a 2K frame, the same code as Develop. Pick the
                stock and push or pull it. Change the format and watch grain and halation scale with it. Let light
                leak in from the canister, then drag across the frame. The loupe shows it at 100%.
              </p>
            </header>
            <WhenNear poster={<Loading label="Loading the darkroom" src={sized("fb-lamp", 1280)} />}>
              <Darkroom />
            </WhenNear>
          </div>
        </section>

        {/* ---------- datasheets ---------- */}
        <section className="kf-sec" id="datasheets" aria-labelledby="kf-data-title">
          <div className="kf-wrap kf-data">
            <header className="kf-head">
              <p className="kf-kicker kf-mono" aria-hidden>03 · Datasheets</p>
              <h2 id="kf-data-title" tabIndex={-1}>Built on measured film, not on a filter.</h2>
              <p className="kf-sub">
                Each stock comes from its datasheet: what each layer sees, how density builds with exposure, and
                the colour of its dyes. These are the curves the engine uses.
              </p>
              <Link href="/technical" className="kf-link" data-testid="landing-technical">How the model works <span aria-hidden>→</span></Link>
            </header>
            <WhenNear poster={<Loading label="Loading the datasheets" ratio="640 / 400" />}>
              <FilmCharts />
            </WhenNear>
          </div>
        </section>

        {/* ---------- RAW in, film out ---------- */}
        <section className="kf-sec" id="raw" aria-labelledby="kf-raw-title">
          <div className="kf-wrap">
            <header className="kf-head">
              <p className="kf-kicker kf-mono" aria-hidden>04 · RAW</p>
              <h2 id="kf-raw-title" tabIndex={-1}>RAW in, film out.</h2>
              <p className="kf-sub">
                Real RAW files, decoded by Kinora's own DNG reader and developed at full size. Left: Kinora Neutral, a
                straight development. Right: a film look. On iPhone, Shoot keeps every shot's RAW for exactly this.
              </p>
            </header>
            <RawCompare />
          </div>
        </section>

        {/* ---------- looks ---------- */}
        <section className="kf-sec" id="looks" aria-labelledby="kf-looks-title">
          <div className="kf-wrap">
            <header className="kf-head kf-head-row">
              <div>
                <p className="kf-kicker kf-mono" aria-hidden>05 · Looks</p>
                <h2 id="kf-looks-title" tabIndex={-1}>{COUNTS.styles} styles in {COUNTS.families} families, built on {COUNTS.filmStocks} film stocks.</h2>
                <p className="kf-sub">Each style is a recipe: a film base, a colourist's grade, texture and lens. Pick one and every part stays editable in Develop.</p>
              </div>
              <Link href="/looks" className="kf-btn-line" data-testid="landing-looks">Browse all looks</Link>
            </header>
          </div>
          <div className="kf-strip-wrap">
            <ul className="kf-strip" aria-label="Looks, rendered on sample frames">
              {LIBRARY.map((l, k) => (
                <li key={l.id}>
                  <Link href="/looks" className="kf-card">
                    <span className="kf-card-frame">
                      <Picture name={`lib-${l.id}`} alt="" sizes="(max-width: 640px) 46vw, 240px" />
                      <span className="kf-card-no kf-mono" aria-hidden>{String(k + 1).padStart(2, "0")}A</span>
                    </span>
                    <b>{l.name}</b>
                    <span>{l.family}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </div>
          <div className="kf-wrap">
            <ul className="kf-families" aria-label="Style families">
              {FAMILIES.map(([f, n]) => <li key={f}><span>{f}</span><b className="kf-mono">{n}</b></li>)}
            </ul>
          </div>
        </section>

        {/* ---------- shoot ---------- */}
        <section className="kf-sec" id="shoot" aria-labelledby="kf-shoot-title">
          <div className="kf-wrap kf-shoot">
            <div className="kf-shoot-copy">
              <p className="kf-kicker kf-mono" aria-hidden>06 · Shoot</p>
              <h2 id="kf-shoot-title" tabIndex={-1}>The look is in the viewfinder.</h2>
              <p className="kf-sub">
                On iPhone and in the browser, Shoot puts the film look on the live picture. Turn the dial: it clicks
                from stock to stock under your thumb.
              </p>
              <dl className="kf-modes">
                <div><dt>Photo</dt><dd>One look, live. On iPhone each shot keeps its RAW, so Develop can re-develop it later.</dd></div>
                <div><dt>Roll</dt><dd>Load 24 or 36 frames of one stock. Choose <i>See it after</i> and you see nothing until the roll is done.</dd></div>
                <div><dt>Reel</dt><dd>Short clips become one film, with crossfades, an opening montage, dates and each clip's sound.</dd></div>
              </dl>
              <div className="kf-cta">
                <Link href="/shoot" className="kf-btn" data-testid="landing-shoot">Open Shoot</Link>
              </div>
            </div>
            <ShootDial />
          </div>
        </section>

        {/* ---------- pro workflow (paper) ---------- */}
        <section className="kf-sec kf-paper" id="workflow" aria-labelledby="kf-pro-title">
          <div className="kf-wrap">
            <header className="kf-head">
              <p className="kf-kicker kf-mono" aria-hidden>07 · Workflow</p>
              <h2 id="kf-pro-title" tabIndex={-1}>Log in, film out. In the editor you already use.</h2>
            </header>
            <div className="kf-pro-grid">
              <div className="kf-pro-col">
                <h3>Cameras</h3>
                <p>Kinora reads {COUNTS.cameraInputs} log formats: each maker's published curve and gamut, developed through film.</p>
                <dl className="kf-spec">{CAMERAS.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
              </div>
              <div className="kf-pro-col">
                <h3>Exports</h3>
                <p>Colour bakes into one 3D LUT, so the preview, the files and every app agree.</p>
                <dl className="kf-spec">{EXPORTS.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
              </div>
              <div className="kf-pro-col">
                <h3>Measured, not guessed</h3>
                <p>The validation kit runs an 81-patch chart through a Kinora LUT in your app and compares every patch with the engine. It passes at a mean ΔE00 of 1 or less, with no patch above 3.</p>
                <div className="kf-table-wrap">
                  <table className="kf-table">
                    <caption className="sr-only">Round-trip self-test results</caption>
                    <thead><tr><th scope="col">Case</th><th scope="col">Mean</th><th scope="col">Max</th><th scope="col"><span className="sr-only">Result</span></th></tr></thead>
                    <tbody>
                      {ROUND_TRIP.map(r => (
                        <tr key={r.case}>
                          <th scope="row">{r.case}</th><td>{r.mean}</td><td>{r.max || "–"}</td>
                          <td><span className={r.pass ? "kf-pass" : "kf-fail"}>{r.pass ? "Pass" : "Fail"}</span></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <p className="kf-fine">The failures are on purpose: the checker names the mistake, such as a gamma 2.2 vs 2.4 mix-up.</p>
              </div>
            </div>
            <p className="kf-pro-more">
              <Link href="/technical" className="kf-link">Technical notes <span aria-hidden>→</span></Link>
              <Link href="/guides" className="kf-link">Editor guides <span aria-hidden>→</span></Link>
            </p>
          </div>
        </section>

        {/* ---------- iPhone beta waitlist ---------- */}
        <Waitlist />

        {/* ---------- close ---------- */}
        <section className="kf-close" aria-labelledby="kf-close-title">
          <div className="kf-wrap">
            <p className="kf-edge kf-mono" aria-hidden><span>KINORA</span><span>▸ ROLL 01</span><span>▸ 36 EXP</span></p>
            <h2 id="kf-close-title">Load a roll.</h2>
            <p className="kf-sub">Develop runs in your browser. Photos stay on your device, and you don't need an account to start.</p>
            <nav className="kf-close-links" aria-label="Start">
              <Link href="/develop" className="kf-btn" onClick={() => track("open_kinora_click")} data-testid="landing-open-2">{EXPERIMENT_COPY.landing_cta[cta]}</Link>
              <Link href="/look-lab" className="kf-btn-line" data-testid="landing-looklab">Match a look in Look Lab</Link>
              <Link href="/guides" className="kf-link">Guides <span aria-hidden>→</span></Link>
            </nav>
          </div>
        </section>

        <aside className="kf-credits" aria-label="Credits">
          <div className="kf-wrap">
            <p>
              Film frames: <a href={TOS_URL} target="_blank" rel="noopener noreferrer">{TOS_CREDIT}</a>, from the 4K masters.
              RAW files: {RAW_FRAMES.map((f, j) => {
                const s = RAW_SOURCES[f.id as keyof typeof RAW_SOURCES];
                return <span key={f.id}>{j ? ", " : ""}<a href={s?.url ?? RAWPIXLS_URL} target="_blank" rel="noopener noreferrer">{f.camera}</a></span>;
              })} from <a href={RAWPIXLS_URL} target="_blank" rel="noopener noreferrer">raw.pixls.us</a>, CC0.
              Photos from Wikimedia Commons: {Object.values(PHOTO_SOURCES).map((p, j) => (
                <span key={p.page}>{j ? "; " : ""}<a href={p.page} target="_blank" rel="noopener noreferrer">{p.title}</a>, {p.author}, {p.license}</span>
              ))}.
              Film datasheet data and the spectral simulation are adapted from{" "}
              <a href="https://github.com/JanLohse/spectral_film_lut" target="_blank" rel="noopener noreferrer">spectral_film_lut</a> by J. Lohse (MIT).
              Look and stock names are Kinora's own; edge codes are Kinora's, not any manufacturer's.
            </p>
          </div>
        </aside>
      </main>
      <Footer />
    </>
  );
}
