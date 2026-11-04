import { useEffect, useState } from "react";
import { Link } from "wouter";
import { Footer } from "@/components/layout/Footer";
import { FilmPipeline } from "./FilmPipeline";
import { SplitCompare } from "./SplitCompare";
import {
  CAMERAS, COMPARE_LOOKS, COUNTS, EXPORTS, FAMILIES, LIBRARY, PHOTOS, PL_NEGATIVES, PL_PRINTS, ROUND_TRIP,
  TEXTURE_FX, TOS_CREDIT, TOS_URL, media,
} from "./landing-data";

/** In-page jump that also works under hash routing (the artifact build). */
function jump(e: React.MouseEvent, id: string) {
  e.preventDefault();
  const el = document.getElementById(id);
  if (!el) return;
  const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  el.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
  (el.querySelector("h2") as HTMLElement | null)?.focus({ preventScroll: true });
}

function EdgeCode({ children }: { children: React.ReactNode }) {
  return <p className="kn-edge" aria-hidden>{children}</p>;
}

// ---------------------------------------------------------------- comparisons
function Comparisons() {
  const [photo, setPhoto] = useState(PHOTOS[0].id);
  const [mode, setMode] = useState<"look" | "print">("look");
  const [look, setLook] = useState(COMPARE_LOOKS[0].id);
  const [neg, setNeg] = useState(PL_NEGATIVES[1].id);
  const [prt, setPrt] = useState(PL_PRINTS[0].id);
  const p = PHOTOS.find(x => x.id === photo)!;
  const lk = COMPARE_LOOKS.find(x => x.id === look)!;
  const after = mode === "look" ? media(`${photo}-${look}`) : media(`${photo}-pl-${neg}-${prt}`);
  const afterName = mode === "look" ? lk.name : `${PL_NEGATIVES.find(n => n.id === neg)!.name} → ${PL_PRINTS.find(x => x.id === prt)!.name}`;

  // Warm the cache for the other choices once the section is in use
  useEffect(() => {
    const t = setTimeout(() => {
      const next = mode === "look" ? COMPARE_LOOKS.map(l => media(`${photo}-${l.id}`)) : PL_PRINTS.map(x => media(`${photo}-pl-${neg}-${x.id}`));
      next.forEach(u => { const i = new Image(); i.decoding = "async"; i.src = u; });
    }, 600);
    return () => clearTimeout(t);
  }, [photo, mode, neg]);

  return (
    <div className="kn-compare">
      <SplitCompare
        id="kn-main-split"
        before={media(`${photo}-source`)}
        after={after}
        alt={`${p.alt}. Left: the frame as released. Right: developed through ${afterName}.`}
        ratio="1440 / 600"
        focus={p.focus}
        tall
        beforeLabel="As shot"
        afterLabel="Kinora"
      />
      <div className="kn-compare-bar">
        <p className="kn-compare-now" aria-live="polite">
          <span className="kn-mono">{p.label}</span>
          <b>{afterName}</b>
          {mode === "look" && <span>{lk.note}</span>}
          {mode === "print" && <span>Any negative through any print. Mid grey prints at aim; contrast and colour change around it.</span>}
        </p>
        <div className="kn-compare-photos" role="radiogroup" aria-label="Photo">
          {PHOTOS.map(ph => (
            <button key={ph.id} type="button" role="radio" aria-checked={ph.id === photo} aria-label={ph.label}
              className="kn-thumb" onClick={() => setPhoto(ph.id)} data-testid={`landing-photo-${ph.id}`}>
              <img src={media(`${ph.id}-source`)} alt="" loading="lazy" decoding="async" width={96} height={40} />
            </button>
          ))}
        </div>
      </div>
      <div className="kn-compare-controls">
        <div className="kn-seg" role="tablist" aria-label="Compare by">
          <button role="tab" aria-selected={mode === "look"} onClick={() => setMode("look")} data-testid="landing-mode-look">Looks</button>
          <button role="tab" aria-selected={mode === "print"} onClick={() => setMode("print")} data-testid="landing-mode-print">Print Lab</button>
        </div>
        {mode === "look" ? (
          <div className="kn-pills" role="radiogroup" aria-label="Look">
            {COMPARE_LOOKS.map(l => (
              <button key={l.id} type="button" role="radio" aria-checked={l.id === look} onClick={() => setLook(l.id)} className="kn-pill">
                <span>{l.name}</span><small>{l.kind}</small>
              </button>
            ))}
          </div>
        ) : (
          <div className="kn-pl">
            <div className="kn-pills" role="radiogroup" aria-label="Negative">
              <span className="kn-pl-k">Negative</span>
              {PL_NEGATIVES.map(n => (
                <button key={n.id} type="button" role="radio" aria-checked={n.id === neg} onClick={() => setNeg(n.id)} className="kn-pill"><span>{n.name}</span></button>
              ))}
            </div>
            <div className="kn-pills" role="radiogroup" aria-label="Print">
              <span className="kn-pl-k">Print</span>
              {PL_PRINTS.map(x => (
                <button key={x.id} type="button" role="radio" aria-checked={x.id === prt} onClick={() => setPrt(x.id)} className="kn-pill"><span>{x.name}</span></button>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- page
export default function Landing() {
  useEffect(() => {
    document.title = "Kinora · film looks for photo and video";
    return () => { document.title = "Kinora"; };
  }, []);

  return (
    <>
      <main id="main" className="kn">
        {/* ---------- hero ---------- */}
        <section className="kn-dark kn-hero" aria-labelledby="kn-hero-title">
          <div className="kn-wrap kn-hero-grid">
            <div className="kn-hero-copy">
              <p className="kn-kicker">Film emulation · web and iPhone</p>
              <h1 id="kn-hero-title">Every frame, developed through&nbsp;film.</h1>
              <p className="kn-lede">
                Kinora models how a negative records light, how it is developed and printed, and runs that on
                your photos, your footage and your iPhone's viewfinder. Then it hands the look to your editor as a LUT.
              </p>
              <div className="kn-cta">
                <Link href="/develop" className="kn-btn" data-testid="landing-open">Open Kinora</Link>
                <a href="#how" className="kn-btn-ghost" onClick={e => jump(e, "how")} data-testid="landing-how">How it works</a>
              </div>
            </div>
            <dl className="kn-hero-spec" aria-label="In numbers">
              <div><dt>Film stocks</dt><dd>{COUNTS.filmStocks}</dd></div>
              <div><dt>Styles</dt><dd>{COUNTS.styles}</dd></div>
              <div><dt>Print Lab negatives</dt><dd>{COUNTS.negatives}</dd></div>
              <div><dt>Camera inputs</dt><dd>{COUNTS.cameraInputs}</dd></div>
            </dl>
          </div>
          <figure className="kn-wrap kn-hero-fig">
            <div className="kn-hero-img">
              <img
                src={media("hero")}
                srcSet={`${media("hero-960")} 960w, ${media("hero")} 1920w`}
                sizes="(max-width: 1320px) 100vw, 1280px"
                width={1920}
                height={800}
                alt="A woman in a lamp-lit room, rendered through K-1 Kinora Print with halation around the lamps and fine grain"
                fetchPriority="high"
                decoding="async"
              />
            </div>
            <figcaption>
              <EdgeCode>KINORA K-1 ▸ 35 ▸ 12A</EdgeCode>
              <span>K-1 Kinora Print, grain and halation, straight from the engine. Frame from <a href={TOS_URL} target="_blank" rel="noopener noreferrer">Tears of Steel</a> (CC BY 3.0).</span>
            </figcaption>
          </figure>
        </section>

        {/* ---------- how film happens ---------- */}
        <section className="kn-paper kn-sec" id="how" aria-labelledby="kn-how-title">
          <div className="kn-wrap">
            <header className="kn-head">
              <p className="kn-kicker">How film happens</p>
              <h2 id="kn-how-title" tabIndex={-1}>Five steps from light to screen. Kinora models each one.</h2>
              <p className="kn-sub">
                A film look is the sum of what happens to light on its way through the camera, the lab and the
                projector. Step through it, and see which Kinora control lives where.
              </p>
            </header>
            <FilmPipeline />
          </div>
        </section>

        {/* ---------- comparisons ---------- */}
        <section className="kn-dark kn-sec" id="compare" aria-labelledby="kn-compare-title">
          <div className="kn-wrap">
            <header className="kn-head">
              <p className="kn-kicker">Live comparisons</p>
              <h2 id="kn-compare-title" tabIndex={-1}>Drag across the frame.</h2>
              <p className="kn-sub">
                Every image on the right came out of Kinora's engine, the same chain that runs in Develop.
                Pick a look, or build your own pairing of negative and print.
              </p>
            </header>
            <Comparisons />

            <h3 className="kn-h3">Texture, switched off and on</h3>
            <div className="kn-fx">
              {TEXTURE_FX.map(fx => (
                <figure key={fx.id} className="kn-fx-item">
                  <SplitCompare
                    before={media(`fx-${fx.id}-off`)}
                    after={media(`fx-${fx.id}-on`)}
                    alt={fx.alt}
                    ratio={fx.ratio}
                    focus={fx.focus}
                    beforeLabel="Off"
                    afterLabel="On"
                  />
                  <figcaption>
                    <b>{fx.name}</b>
                    <span className="kn-mono">{fx.where}</span>
                    <p>{fx.body}</p>
                  </figcaption>
                </figure>
              ))}
            </div>
            <p className="kn-credit">
              Frames from <a href={TOS_URL} target="_blank" rel="noopener noreferrer">Tears of Steel</a>, (CC) Blender Foundation, CC BY 3.0,
              developed by Kinora. Left side: the released frame.
            </p>
          </div>
        </section>

        {/* ---------- looks library ---------- */}
        <section className="kn-paper kn-sec" id="looks" aria-labelledby="kn-looks-title">
          <div className="kn-wrap">
            <header className="kn-head kn-head-row">
              <div>
                <p className="kn-kicker">Looks library</p>
                <h2 id="kn-looks-title" tabIndex={-1}>{COUNTS.styles} styles in {COUNTS.families} families. {COUNTS.filmStocks} film stocks.</h2>
              </div>
              <Link href="/looks" className="kn-btn-line" data-testid="landing-looks">Browse all looks</Link>
            </header>
          </div>
          <div className="kn-strip-wrap">
            <ul className="kn-strip" aria-label="Looks, rendered on sample frames">
              {LIBRARY.map((l, k) => (
                <li key={l.id}>
                  <Link href="/looks" className="kn-strip-card">
                    <span className="kn-strip-frame">
                      <img src={media(`lib-${l.id}`)} alt="" loading="lazy" decoding="async" width={560} height={700} />
                      <span className="kn-strip-no kn-mono" aria-hidden>{String(k + 1).padStart(2, "0")}A</span>
                    </span>
                    <b>{l.name}</b>
                    <span>{l.family}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </div>
          <div className="kn-wrap">
            <ul className="kn-families" aria-label="Style families">
              {FAMILIES.map(([f, n]) => <li key={f}><span>{f}</span><b className="kn-mono">{n}</b></li>)}
            </ul>
            <p className="kn-fine">
              Each style is a recipe: a film base, a colourist's grade, texture and lens. Pick one and every part stays
              editable in Develop.
            </p>
          </div>
        </section>

        {/* ---------- pro workflow ---------- */}
        <section className="kn-paper kn-sec kn-pro" id="workflow" aria-labelledby="kn-pro-title">
          <div className="kn-wrap">
            <header className="kn-head">
              <p className="kn-kicker">Pro workflow</p>
              <h2 id="kn-pro-title" tabIndex={-1}>Log in, film out. In the editor you already use.</h2>
            </header>
            <div className="kn-pro-grid">
              <div className="kn-pro-col">
                <h3>Cameras</h3>
                <p>Kinora decodes each maker's published log curve and gamut, then develops the scene light through film.</p>
                <dl className="kn-spec">
                  {CAMERAS.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}
                </dl>
              </div>
              <div className="kn-pro-col">
                <h3>Exports</h3>
                <p>Colour bakes into one 3D LUT, so the preview, the files and every app agree.</p>
                <dl className="kn-spec">
                  {EXPORTS.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}
                </dl>
              </div>
              <div className="kn-pro-col kn-measured">
                <h3>Measured, not guessed</h3>
                <p>
                  The validation kit puts an 81-patch chart through a Kinora LUT in your app, then compares every
                  patch with the engine in ΔE00. It passes at a mean of 1 or less and no patch above 3.
                </p>
                <table className="kn-table">
                  <caption className="sr-only">Round-trip self-test results</caption>
                  <thead><tr><th scope="col">Case</th><th scope="col">Mean</th><th scope="col">Max</th><th scope="col"><span className="sr-only">Result</span></th></tr></thead>
                  <tbody>
                    {ROUND_TRIP.map(r => (
                      <tr key={r.case}>
                        <th scope="row">{r.case}</th>
                        <td>{r.mean}</td><td>{r.max || "–"}</td>
                        <td><span className={r.pass ? "kn-pass" : "kn-fail"}>{r.pass ? "Pass" : "Fail"}</span></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <p className="kn-fine">The failures are on purpose: the checker names the mistake, such as a gamma 2.2 vs 2.4 mix-up.</p>
              </div>
            </div>
            <p className="kn-pro-more">
              <Link href="/technical" className="kn-link" data-testid="landing-technical">Read how the model works</Link>
              <Link href="/guides" className="kn-link">Editor guides</Link>
            </p>
          </div>
        </section>

        {/* ---------- shoot ---------- */}
        <section className="kn-dark kn-sec" id="shoot" aria-labelledby="kn-shoot-title">
          <div className="kn-wrap kn-shoot">
            <div className="kn-phone" aria-hidden>
              <img src={media("shoot")} alt="" loading="lazy" decoding="async" width={450} height={800} />
              <div className="kn-phone-top kn-mono"><span>ROLL · 14 / 36</span><span>EV +⅓</span></div>
              <div className="kn-phone-dial">
                <span>N-500T</span><span className="is-on">P-400</span><span>K-1</span><span>V-50</span>
              </div>
              <div className="kn-phone-modes"><span>Photo</span><span className="is-on">Roll</span><span>Reel</span></div>
              <span className="kn-phone-shutter" />
            </div>
            <div className="kn-shoot-copy">
              <p className="kn-kicker">Shoot</p>
              <h2 id="kn-shoot-title" tabIndex={-1}>The look is in the viewfinder.</h2>
              <p className="kn-lede">
                On iPhone and in the browser, Shoot puts the film look on the live picture. Turn the look dial and
                the exposure dial with a click under your thumb; a light meter reads the scene.
              </p>
              <dl className="kn-modes">
                <div><dt>Photo</dt><dd>One look, live. On iPhone each shot keeps its RAW, which Develop can re-develop later, and saves a graded copy to Photos.</dd></div>
                <div><dt>Roll</dt><dd>Load 24 or 36 frames of one stock. Choose <i>See it after</i> and the viewfinder stays neutral until the roll is done.</dd></div>
                <div><dt>Reel</dt><dd>Short clips become one film: crossfades, an opening montage, dates and captions, each clip's sound.</dd></div>
              </dl>
              <div className="kn-cta">
                <Link href="/shoot" className="kn-btn" data-testid="landing-shoot">Open Shoot</Link>
              </div>
            </div>
          </div>
        </section>

        {/* ---------- closing ---------- */}
        <section className="kn-paper kn-close" aria-labelledby="kn-close-title">
          <div className="kn-wrap">
            <h2 id="kn-close-title">Load a roll.</h2>
            <p className="kn-sub">Develop runs in your browser. Photos stay on your device, and no account is needed to start.</p>
            <nav className="kn-close-links" aria-label="Start">
              <Link href="/develop" className="kn-btn" data-testid="landing-open-2">Open Kinora</Link>
              <Link href="/look-lab" className="kn-btn-line" data-testid="landing-looklab">Match a look in Look Lab</Link>
              <Link href="/guides" className="kn-link">Guides</Link>
            </nav>
          </div>
        </section>

        <aside className="kn-paper kn-credits" aria-label="Credits">
          <div className="kn-wrap">
            <p>
              Sample frames: <a href={TOS_URL} target="_blank" rel="noopener noreferrer">{TOS_CREDIT}</a>.
              Film datasheet data and the spectral simulation are adapted from{" "}
              <a href="https://github.com/JanLohse/spectral_film_lut" target="_blank" rel="noopener noreferrer">spectral_film_lut</a> by J. Lohse (MIT).
              Look and stock names are Kinora's own. <Link href="/technical" className="kn-link">Technical notes</Link>
            </p>
          </div>
        </aside>
      </main>
      <Footer />
    </>
  );
}
