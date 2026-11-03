import { Link } from "wouter";
import { Footer } from "@/components/layout/Footer";

// What you can hand the solver. Plain sentences, no card grid: the page should
// read like the instrument it is describing.
const WAYS_IN = [
  {
    n: "01",
    title: "Reference stills",
    body: "One or many graded frames. Look Lab reads how they are rendered \u2014 tone, colour, texture \u2014 not what is in them, so a red backdrop does not paint your shot red.",
  },
  {
    n: "02",
    title: "A video clip",
    body: "Frames are sampled across the whole clip; black frames, end cards and near-duplicates are skipped, so no single frame decides the look.",
  },
  {
    n: "03",
    title: "A matched pair",
    body: "You know both ends. Every source pixel is placed and its target accumulated, so the look is solved directly \u2014 and the error is measured on the frames you supplied.",
  },
];

const TOOLS = [
  {
    name: "Check LUT",
    body: "Out-of-range points, banding runs, and a 0\u2013100 score before a LUT reaches a session.",
  },
  {
    name: "Convert",
    body: "Read .cube, .3dl or .lut and re-export, so a look can move between tools that disagree on formats.",
  },
  {
    name: "Repair LUT",
    body: "Clamp out-of-range values and clear NaN points, so a LUT that trips a validator still gets through.",
  },
  {
    name: "My looks",
    body: "Keep your looks in one place, grouped by category, ready to reapply or export as LUTs.",
  },
];

const SPECS = [
  { k: "Lattice", v: "17\u00b3 \u2014 65\u00b3" },
  { k: "Interpolation", v: "Tetrahedral" },
  { k: "Precision", v: "8 \u2014 12 bit" },
  { k: "Output", v: ".cube .3dl .lut .look .xmp .dctl" },
];

const MEASURED = [
  { k: "Mean \u0394E00", v: "2.66" },
  { k: "p95", v: "6.59" },
  { k: "Reproduced", v: "48\u201383", small: true },
];

const SHOTS = [
  {
    title: "Matched pair",
    src: "/media/shots/studio-pair.png",
    alt: "Look Lab with a before frame and an after frame loaded",
    body: "Both ends known. The LUT is solved directly and scored in \u0394E00.",
  },
  {
    title: "Refine",
    src: "/media/shots/studio-image-refine.png",
    alt: "Refine stage with intensity, grid size, format and precision controls",
    body: "Intensity, grid, format and precision — set before the solve.",
  },
  {
    title: "Preview",
    src: "/media/shots/studio-image-preview.png",
    alt: "Look Lab preview comparing the original frame with the graded frame",
    body: "Drag the split to check the fit before exporting.",
  },
];

const GRADES = [
  { name: "Licorice", src: "/media/reference/licorice.png", reproduced: "48" },
  { name: "Cliff", src: "/media/reference/cliff.png", reproduced: "58" },
  { name: "Gems", src: "/media/reference/gems.png", reproduced: "62" },
  { name: "Bat", src: "/media/reference/bat.png", reproduced: "83" },
];

const SOURCES = [
  {
    name: "Sharma 2005",
    href: "https://hajim.rochester.edu/ece/sites/gsharma/ciede2000/",
    note: "CIEDE2000 implementation notes and supplementary test data.",
  },
  {
    name: "ACES",
    href: "https://acescentral.com/",
    note: "Academy Color Encoding System, the reference for scene-linear colour.",
  },
  {
    name: "OpenColorIO",
    href: "https://opencolorio.org/",
    note: "Open colour-management framework and LUT format reference.",
  },
  {
    name: "DaVinci Resolve",
    href: "https://www.blackmagicdesign.com/products/davinciresolve",
    note: "Host application for .cube and .dctl LUTs.",
  },
];

const PLANS: Array<{
  name: string;
  price: string;
  cadence: string;
  lines: string[];
  cta: string;
  href: string;
  featured?: boolean;
}> = [
  {
    name: "Free",
    price: "$0",
    cadence: "to start",
    lines: ["3 looks / month", "17\u00b3 grid", ".cube only", "3 saved LUTs"],
    cta: "Create account",
    href: "/auth",
  },
  {
    name: "Creator",
    price: "$7",
    cadence: "per month",
    lines: ["Unlimited looks", "17\u00b3 \u00b7 33\u00b3", ".cube .3dl .look", "30 saved LUTs"],
    cta: "Upgrade",
    href: "/upgrade",
  },
  {
    name: "Pro",
    price: "$12",
    cadence: "per month",
    lines: [
      "Everything in Creator",
      "Up to 65\u00b3",
      "Analyzer + Optimizer",
      "All formats incl. Resolve .dctl",
      "Unlimited storage",
    ],
    cta: "Upgrade",
    href: "/upgrade",
    featured: true,
  },
  {
    name: "Studio",
    price: "$25",
    cadence: "per month",
    lines: ["Everything in Pro", "Unlimited storage", "Priority on new builds"],
    cta: "Upgrade",
    href: "/upgrade",
  },
];

export default function Landing() {
  return (
    <>
      <main id="main">
        {/* ---------- hero ---------- */}
        <section className="studio-hero">
          <div className="studio-hero-main">
            <p className="studio-kicker">Film looks for photo &amp; video</p>
            <h1>Develop your shots through film.</h1>
            <p className="studio-lede">
              Shoot or import, develop through modelled film stocks, or match any look you love in
              Look Lab. Then take it to Resolve, Premiere, Final Cut and CapCut as a LUT.
            </p>
            <div className="studio-cta">
              <Link href="/studio" className="studio-btn" data-testid="landing-create">
                Open Look Lab
              </Link>
              <Link href="/lab" className="studio-btn-ghost" data-testid="landing-edit">
                Develop a photo free
              </Link>
              <a href="#how-it-works" className="studio-link">
                How it works
              </a>
            </div>
          </div>
          <aside className="studio-hero-note">
            <span className="studio-kicker">What a LUT will not do</span>
            <p>
              A 3D LUT maps colour to colour. It cannot see where a pixel sits in the frame, so
              windows, split toning and local tone mapping survive only partly. Measured
              reproduction of real film looks: 48–83%.
            </p>
          </aside>
        </section>

        {/* ---------- screenshots ---------- */}
        <section className="studio-section" id="studio-shots">
          <div className="studio-section-head">
            <h2>Inside Kinora.</h2>
            <span className="studio-kicker">Source · refine · preview</span>
          </div>
          <div className="studio-shots">
            {SHOTS.map((shot) => (
              <figure className="studio-shot" key={shot.title}>
                <img
                  src={shot.src}
                  alt={shot.alt}
                  width={1440}
                  height={1000}
                  loading="lazy"
                  decoding="async"
                />
                <figcaption>
                  <span className="studio-kicker">{shot.title}</span>
                  <p>{shot.body}</p>
                </figcaption>
              </figure>
            ))}
          </div>
        </section>

        {/* ---------- for colourists: specs + measured residual ---------- */}
        <section className="studio-section" id="for-colourists">
          <div className="studio-section-head">
            <h2>For colourists.</h2>
            <span className="studio-kicker">Specs · measured residual</span>
          </div>
          <div className="studio-colourists">
            <div>
              <p className="studio-lede" style={{ marginTop: 0 }}>
                Kinora fits a 3D LUT to a matched before/after pair and reports the residual in{" "}
                <b>ΔE00</b> — mean and p95 — on the frames you supplied.
              </p>
              <dl className="studio-specs">
                {SPECS.map((s) => (
                  <div key={s.k}>
                    <dt>{s.k}</dt>
                    <dd>{s.v}</dd>
                  </div>
                ))}
              </dl>
            </div>
            <div>
              <div aria-label="Measured residual" className="studio-stats" style={{ padding: 0 }}>
                {MEASURED.map((m) => (
                  <div key={m.k} className="studio-stat">
                    <span>{m.k}</span>
                    <b>
                      {m.v}
                      {m.small && <small>%</small>}
                    </b>
                  </div>
                ))}
              </div>
              <p className="studio-fine" style={{ padding: 0, marginTop: 10 }}>
                In-sample on four reference grades, fitted at 65³; reproduction = 1 − residual
                ΔE00 / grade ΔE00. p95 is the working figure. Expect more residual on new footage.
              </p>
            </div>
          </div>
        </section>

        {/* ---------- reference grades ---------- */}
        <section className="studio-section" id="measurements">
          <div className="studio-section-head">
            <h2>Four looks, measured.</h2>
            <span className="studio-kicker">48–83% reproduced</span>
          </div>
          <div className="studio-grades">
            {GRADES.map((grade) => (
              <figure className="studio-grade" key={grade.name}>
                <img
                  src={grade.src}
                  alt={`${grade.name} reference grade on the test frame`}
                  width={784}
                  height={256}
                  loading="lazy"
                  decoding="async"
                />
                <figcaption>
                  <span>{grade.name}</span>
                  <b>
                    {grade.reproduced}
                    <small>%</small>
                  </b>
                </figcaption>
              </figure>
            ))}
          </div>
          <p className="studio-media-note">
            Reproduction = 1 − residual ΔE00 / grade ΔE00, in-sample at 65³. The maximum is a
            single-pixel outlier; p95 is the working figure.
          </p>
        </section>

        {/* ---------- sources ---------- */}
        <section className="studio-section" id="sources">
          <div className="studio-section-head">
            <h2>Method &amp; sources.</h2>
            <span className="studio-kicker">Open references</span>
          </div>
          <ul className="studio-sources">
            {SOURCES.map((source) => (
              <li key={source.name}>
                <a href={source.href} target="_blank" rel="noopener noreferrer">
                  {source.name}
                </a>
                <span>{source.note}</span>
              </li>
            ))}
          </ul>
        </section>

        {/* ---------- ways in ---------- */}
        <section className="studio-section" id="how-it-works">
          <div className="studio-section-head">
            <h2>Bring a reference. Take the look.</h2>
            <span className="studio-kicker">Look Lab · three ways in</span>
          </div>
          <div className="studio-cols">
            {WAYS_IN.map((w) => (
              <article key={w.n} className="studio-col">
                <span className="studio-col-n">{w.n}</span>
                <h3>{w.title}</h3>
                <p>{w.body}</p>
              </article>
            ))}
          </div>
        </section>

        {/* ---------- toolkit ---------- */}
        <section className="studio-section">
          <div className="studio-section-head">
            <h2>Then check it, fix it, keep it.</h2>
            <span className="studio-kicker">Toolkit</span>
          </div>
          <dl className="studio-list">
            {TOOLS.map((t) => (
              <div key={t.name} className="studio-list-row">
                <dt>{t.name}</dt>
                <dd>{t.body}</dd>
              </div>
            ))}
          </dl>
        </section>

        {/* ---------- pricing ---------- */}
        <section className="studio-section">
          <div className="studio-section-head">
            <h2>Plans</h2>
            <span className="studio-kicker">No seats, no call</span>
          </div>
          <div className="studio-plans">
            {PLANS.map((p) => (
              <article key={p.name} className={p.featured ? "studio-plan is-featured" : "studio-plan"}>
                <h3>{p.name}</h3>
                <p className="studio-price">
                  {p.price}
                  <small>{p.cadence}</small>
                </p>
                <ul>
                  {p.lines.map((l) => (
                    <li key={l}>{l}</li>
                  ))}
                </ul>
                <Link href={p.href} className={p.featured ? "studio-btn" : "studio-btn-ghost"}>
                  {p.cta}
                </Link>
              </article>
            ))}
          </div>
        </section>
      </main>

      <Footer />
    </>
  );
}
