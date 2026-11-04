import { useEffect, useState } from "react";
import { Link } from "wouter";
import { Footer } from "@/components/layout/Footer";
import { DevelopDiagram, LightDiagram } from "./FilmPipeline";
import { TECH_DATA } from "./technical-data";

/**
 * Technical notes (/technical): Kinora's colour and texture model as the code
 * implements it, with the approximations stated. Equations are plain HTML.
 */

// ---------------------------------------------------------------- math bits
const V = ({ children }: { children: React.ReactNode }) => <var>{children}</var>;
function Frac({ n, d }: { n: React.ReactNode; d: React.ReactNode }) {
  return <span className="tp-frac"><span>{n}</span><span>{d}</span></span>;
}
function Eq({ children, n }: { children: React.ReactNode; n: number }) {
  return (
    <div className="tp-eq" role="math">
      <div className="tp-eq-body">{children}</div>
      <span className="tp-eq-n" aria-hidden>({n})</span>
    </div>
  );
}
function Where({ rows }: { rows: [React.ReactNode, React.ReactNode][] }) {
  return (
    <dl className="tp-where">
      {rows.map(([k, v], i) => <div key={i}><dt>{k}</dt><dd>{v}</dd></div>)}
    </dl>
  );
}
function Note({ children }: { children: React.ReactNode }) {
  return <p className="tp-note"><b>Approximation.</b> {children}</p>;
}
const Code = ({ children }: { children: React.ReactNode }) => <code className="tp-code">{children}</code>;

// ---------------------------------------------------------------- charts
function CurvesChart({ which }: { which: "negative" | "print" }) {
  const f = TECH_DATA[which];
  const neg = which === "negative";
  // negative: log exposure in stops around grey (exposure base 2); print: log10 H
  const x0 = neg ? -8 : -0.7, x1 = neg ? 8 : 2.3, yMax = neg ? 3.2 : 4.2;
  const X = (x: number) => 48 + ((x - x0) / (x1 - x0)) * 412;
  const Y = (y: number) => 226 - (y / yMax) * 196;
  const cls = ["kn-d-red", "kn-d-green", "kn-d-blue"];
  const ticks = neg ? [-8, -4, 0, 4, 8] : [0, 1, 2];
  return (
    <svg viewBox="0 0 480 280" role="img" aria-labelledby={`tp-c-${which}`}>
      <title id={`tp-c-${which}`}>{neg ? "Datasheet characteristic curves of the daylight cine negative, red, green and blue layers, density against stops from mid grey" : "Datasheet characteristic curves of the standard projection print, density against log exposure"}</title>
      {ticks.map(t => (
        <g key={t}>
          <line x1={X(t)} x2={X(t)} y1="24" y2="226" className="kn-d-grid" />
          <text x={X(t)} y="246" className="kn-d-tick" textAnchor="middle">{neg && t > 0 ? `+${t}` : t}</text>
        </g>
      ))}
      {(neg ? [0, 1, 2, 3] : [0, 1, 2, 3, 4]).map(d => <text key={d} x="38" y={Y(d) + 4} className="kn-d-tick" textAnchor="end">{d}</text>)}
      <text x="460" y="272" className="kn-d-axis" textAnchor="end">{neg ? "stops from mid grey" : "log₁₀ exposure"}</text>
      <text x="14" y="16" className="kn-d-axis">{neg ? "status M density" : "status A density"}</text>
      {(f.curves as readonly (readonly (readonly number[])[])[]).map((c, i) => (
        <path key={i} className={`kn-d-line ${cls[i]}`} d={c.filter(p => p[0] >= x0 && p[0] <= x1).map((p, k) => `${k ? "L" : "M"}${X(p[0]).toFixed(1)},${Y(p[1]).toFixed(1)}`).join("")} />
      ))}
    </svg>
  );
}

function GammaChart() {
  const tau = 180, X = (t: number) => 48 + (t / 320) * 412, Y = (g: number) => 226 - ((g - 0.6) / 0.8) * 196;
  const norm = 1 - Math.exp(-180 / tau);
  let d = "";
  for (let t = 90; t <= 320; t += 5) d += `${d ? "L" : "M"}${X(t).toFixed(1)},${Y((1 - Math.exp(-t / tau)) / norm).toFixed(1)}`;
  return (
    <svg viewBox="0 0 480 280" role="img" aria-labelledby="tp-c-gamma">
      <title id="tp-c-gamma">Relative gamma against developer time, with the four ECN-2 push and pull times marked</title>
      {[0, 100, 200, 300].map(t => (
        <g key={t}><line x1={X(t)} x2={X(t)} y1="24" y2="226" className="kn-d-grid" /><text x={X(t)} y="246" className="kn-d-tick" textAnchor="middle">{t}</text></g>
      ))}
      {[0.6, 1, 1.4].map(g => <text key={g} x="38" y={Y(g) + 4} className="kn-d-tick" textAnchor="end">{g.toFixed(1)}</text>)}
      <line x1={X(0)} x2={X(320)} y1={Y(1)} y2={Y(1)} className="kn-d-grid" strokeDasharray="3 4" />
      <path d={d} className="kn-d-line kn-d-ink" />
      {TECH_DATA.dev.map(p => (
        <g key={p.push}>
          <circle cx={X(p.seconds)} cy={Y(p.gamma)} r="4.5" className={p.push ? "tp-dot-accent" : "tp-dot"} />
          <text x={X(p.seconds) + (p.push === 2 ? -9 : 9)} y={Y(p.gamma) + 18} className="kn-d-tick" textAnchor={p.push === 2 ? "end" : "start"}>{p.push > 0 ? `+${p.push}` : p.push === 0 ? "N" : p.push} · ×{p.gamma.toFixed(2)}</text>
        </g>
      ))}
      <text x="460" y="272" className="kn-d-axis" textAnchor="end">developer time, s</text>
      <text x="14" y="16" className="kn-d-axis">relative gamma</text>
    </svg>
  );
}

// ---------------------------------------------------------------- page
const TOC: [string, string][] = [
  ["overview", "Overview"],
  ["colour", "Colour management and log"],
  ["exposure", "Film exposure"],
  ["development", "Development"],
  ["print", "Print stage"],
  ["grain", "Grain"],
  ["halation", "Halation and scatter"],
  ["leaks", "Light leaks"],
  ["skin", "Skin"],
  ["export", "LUT export and validation"],
  ["next", "What's next"],
  ["references", "References"],
];

function Section({ id, n, title, children }: { id: string; n: number; title: string; children: React.ReactNode }) {
  return (
    <section id={id} className="tp-sec" aria-labelledby={`${id}-h`}>
      <h2 id={`${id}-h`}><span className="tp-n">{String(n).padStart(2, "0")}</span>{title}</h2>
      {children}
    </section>
  );
}

export default function Technical() {
  const [active, setActive] = useState("overview");
  // Contents start open beside the text on wide screens, folded on phones
  const [wide] = useState(() => typeof window === "undefined" || !window.matchMedia || window.matchMedia("(min-width: 1001px)").matches);
  useEffect(() => {
    document.title = "Kinora · technical notes";
    const els = TOC.map(([id]) => document.getElementById(id)).filter(Boolean) as HTMLElement[];
    if (!("IntersectionObserver" in window)) return;
    const io = new IntersectionObserver(es => {
      const vis = es.filter(e => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
      if (vis[0]) setActive(vis[0].target.id);
    }, { rootMargin: "-15% 0px -70% 0px" });
    els.forEach(e => io.observe(e));
    return () => { io.disconnect(); document.title = "Kinora"; };
  }, []);

  const go = (e: React.MouseEvent, id: string) => {
    e.preventDefault();
    const el = document.getElementById(id);
    if (!el) return;
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    el.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
    (el.querySelector("h2") as HTMLElement | null)?.setAttribute("tabindex", "-1");
    (el.querySelector("h2") as HTMLElement | null)?.focus({ preventScroll: true });
  };

  let eq = 0;
  const E = () => ++eq;

  return (
    <>
      <main id="main" className="kn tp">
        <header className="tp-hero kn-paper">
          <div className="kn-wrap">
            <p className="kn-kicker">Technical notes · how Kinora develops a picture</p>
            <h1>The model, written down.</h1>
            <p className="kn-lede">
              What Kinora computes between your pixels and the finished frame: a spectral negative, development,
              a printer, a projector, then texture on top. Each section names the file it lives in and says where
              the model is an approximation.
            </p>
          </div>
        </header>

        <div className="kn-wrap tp-layout">
          <nav className="tp-toc" aria-label="Contents">
            <details open={wide}>
              <summary>Contents</summary>
              <ol>
                {TOC.map(([id, label], i) => (
                  <li key={id}>
                    <a href={`#${id}`} onClick={e => go(e, id)} aria-current={active === id ? "true" : undefined}>
                      <span className="kn-mono">{String(i + 1).padStart(2, "0")}</span>{label}
                    </a>
                  </li>
                ))}
              </ol>
            </details>
          </nav>

          <article className="tp-body">
            <Section id="overview" n={1} title="Overview">
              <p>
                Every colour decision in Kinora is baked into one 3D lookup table on the CPU
                (<Code>pipeline.ts</Code>), so the live preview, photo and video export, and every LUT you take to
                another app run the same transform. Texture is spatial, so it runs afterwards in a WebGL2 pass
                (<Code>renderer.ts</Code>). For a film look, the colour path is:
              </p>
              <ol className="tp-chain">
                <li><b>Input.</b> Display sRGB or camera log, decoded to scene-linear Rec.709.</li>
                <li><b>Pre-film grade.</b> ASC CDL wheels, log contrast and six-vector HSL on DaVinci Intermediate codes (<Code>grade.ts</Code>).</li>
                <li><b>Negative.</b> Pixel to spectrum, spectrum to three layer exposures, exposures to dye densities (<Code>filmsim/sim.ts</Code>).</li>
                <li><b>Print or scan.</b> Printer light through the negative onto print stock, then projected; or the negative scanned and inverted.</li>
                <li><b>Display.</b> Grey balance, saturation in OkLab, gamut compression, sRGB encode, then the post-film grade and the skin line.</li>
                <li><b>Texture.</b> Halation, bloom and resolution before the LUT in linear light; skin protect, leaks, grain after it.</li>
              </ol>
              <p>
                The film chain is a TypeScript port of <a href="https://github.com/JanLohse/spectral_film_lut" target="_blank" rel="noopener noreferrer">spectral_film_lut</a> by
                J. Lohse (MIT), using its converted datasheet data: 28 camera negatives, five colour print stocks, one B&W print film and seven
                reversal and instant films. Where Kinora departs from upstream, the code comments say so and so does this page.
                Because the chain is expensive, each stock is baked once into a 33³ table over a log₂ shaper spanning −8 to +6 stops around
                mid grey, and sampled trilinearly afterwards.
              </p>
            </Section>

            <Section id="colour" n={2} title="Colour management and log inputs">
              <p>
                Photos arrive as display sRGB and are linearised with the sRGB transfer function. Phone JPEG and HEIC files carry a baked S-curve
                and extra saturation; an optional "undo phone processing" eases both back before development. Camera log footage is decoded with
                each maker's published curve and converted from its gamut to Rec.709 primaries (<Code>logspaces.ts</Code>):
              </p>
              <Eq n={E()}>
                <V>c</V><sub>709</sub> = <V>M</V><sub>gamut→709</sub> · <V>f</V><sup>−1</sup>(<V>v</V>),
                &nbsp;&nbsp; <V>M</V><sub>gamut→709</sub> = <V>M</V><sub>709</sub><sup>−1</sup> <V>M</V><sub>gamut</sub>
              </Eq>
              <Where rows={[
                [<V>v</V>, "the camera's code value per channel, 0 to 1"],
                [<><V>f</V><sup>−1</sup></>, "the maker's log-to-linear curve (piecewise: a linear toe, then exponential)"],
                [<><V>M</V><sub>gamut</sub></>, "RGB to XYZ for the camera gamut's primaries and D65 white, built from the published chromaticities"],
              ]} />
              <p>
                Supported: DaVinci Intermediate / Wide Gamut, Blackmagic Film Gen 5, Sony S-Log3 / S-Gamut3.Cine, ARRI LogC3 (EI 800) and LogC4,
                Panasonic V-Log, RED Log3G10, Canon Log 2 (v1.2) and Log 3 with Cinema Gamut, Fujifilm F-Log and F-Log2, Nikon N-Log, Apple Log,
                and Rec.709 camera video. DJI D-Log M has no published maths, so it goes through DJI's own Rec.709 LUT first, then the
                BT.709 camera curve is inverted. Every curve and matrix was checked against colour-science 0.4.7: encodings agree to under 10⁻⁷ at
                0, 0.1%, 1%, 18%, 90%, 4× and 16× grey. Apple Log 2 is left out because its specification is not public in a form we could verify.
              </p>
              <p>Wide-gamut colours that land outside Rec.709 are brought back by desaturating toward their own luminance, just enough:</p>
              <Eq n={E()}>
                <V>c</V>′ = <V>Y</V> + (<V>c</V> − <V>Y</V>) · <V>t</V>, &nbsp;&nbsp;
                <V>t</V> = <Frac n={<V>Y</V>} d={<><V>Y</V> − min(<V>c</V>)</>} />
              </Eq>
              <Note>This keeps hue and luminance of neon and saturated lights, but it is a clip-style fit, not a smooth gamut compression with a protected core.</Note>
            </Section>

            <Section id="exposure" n={3} title="Film exposure via spectral sensitivities">
              <p>
                A film layer responds to a spectrum, not to RGB. Kinora converts linear RGB to XYZ, then picks a smooth, non-negative spectrum
                with that colour. Spectra are solved on a 33 × 33 grid over xy chromaticity (380 to 780 nm at 10 nm, 41 samples) by non-negative
                least squares with a smoothness penalty, as upstream does:
              </p>
              <Eq n={E()}>
                <V>s</V><sub>xy</sub> = arg min<sub><V>s</V> ≥ 0</sub> ‖ <V>C</V><sup>T</sup><V>s</V> − <V>t</V><sub>xy</sub> ‖² + ‖ <V>D</V><sub>1</sub><V>s</V> ‖²
              </Eq>
              <Where rows={[
                [<V>C</V>, "CIE 1931 2° colour-matching functions, 41 × 3"],
                [<><V>t</V><sub>xy</sub></>, "the node's chromaticity as XYZ with Y = 1"],
                [<><V>D</V><sub>1</sub></>, "first-difference matrix: penalises jagged spectra"],
              ]} />
              <p>
                Each node is solved lazily with the Lawson–Hanson active-set method and normalised so that its X + Y + Z is 1. A pixel's
                spectrum is the barycentric blend of its three surrounding nodes, scaled by its own X + Y + Z. Each layer's exposure is then
                the spectrum weighed against that layer's datasheet sensitivity:
              </p>
              <Eq n={E()}>
                <V>H</V><sub><V>i</V></sub> = <V>k</V><sub><V>i</V></sub> · 2<sup><V>EV</V></sup> · Σ<sub>λ</sub> <V>s</V>(λ) · 10<sup>log <V>S</V><sub><V>i</V></sub>(λ)</sup> + <V>F</V><sub><V>i</V></sub>,
                &nbsp;&nbsp; <V>k</V><sub><V>i</V></sub> = <Frac n={<>12.5 / ISO</>} d={<><V>H</V><sub><V>i</V></sub>(grey<sub>18%</sub>)</>} />
              </Eq>
              <Where rows={[
                [<><V>S</V><sub><V>i</V></sub>(λ)</>, "spectral sensitivity of layer i (red, green, blue), from the datasheet"],
                [<><V>k</V><sub><V>i</V></sub></>, "normalises an 18% grey card in D65 to the ISO exposure 12.5 / ISO lux-seconds, i.e. the grey card is the white balance"],
                [<><V>F</V><sub><V>i</V></sub></>, "optional pre-flash, a uniform exposure (see Print stage)"],
              ]} />
              <p>
                The sum over wavelength is folded into the grid too: each node stores its three layer exposures, so a pixel costs one
                barycentric lookup. Colour negatives then apply a 3 × 3 matrix to log exposure that stands in for the dye masking between layers.
                It is the inverse of the stock's printing-density crosstalk, row-normalised so neutral greys are unchanged, and blended with
                the identity by the stock's masking strength.
              </p>
              <figure className="tp-fig">
                <LightDiagram />
                <figcaption>Spectral sensitivity of the daylight cine negative used by N-250D Day Cine (Kodak 5207 datasheet data), each layer normalised to its peak, three decades shown.</figcaption>
              </figure>
              <Note>
                A smooth spectrum is one of many that match a colour. Real surfaces and lights can be spikier (fluorescent and LED light especially),
                and those metamers would record differently on film. The scene is also treated as lit by D65, since the grey card balances it.
              </Note>
            </Section>

            <Section id="development" n={4} title="Development">
              <p>
                Log exposure becomes density along each layer's characteristic curve. The datasheet points are interpolated with
                PCHIP (shape-preserving cubic) onto a 1024-point grid. For negatives, past the last measured point the curve continues as a logistic shoulder
                with the same end slope, so overexposure rolls off instead of clipping. For status-M negatives the measured densities are unmixed
                into per-layer dye amounts and kept monotonic, since datasheet noise can otherwise make the deepest shadows darken as exposure rises.
              </p>
              <Eq n={E()}>
                <V>D</V><sub><V>i</V></sub> = <V>φ</V><sub><V>i</V></sub>( log<sub>10</sub> <V>H</V><sub><V>i</V></sub> )
              </Eq>
              <div className="tp-figs">
                <figure className="tp-fig"><CurvesChart which="negative" /><figcaption>Negative (Kodak 5207 datasheet points), exposure in stops from mid grey.</figcaption></figure>
                <figure className="tp-fig"><CurvesChart which="print" /><figcaption>Standard projection print (Kodak 2383 datasheet points).</figcaption></figure>
              </div>
              <h3>Push and pull</h3>
              <p>
                Print Lab offers pull −1, push +1 and push +2. Kodak's ECN-2 guidance gives developer times of 150 s, 180 s (normal),
                220 s and 280 s. Gamma grows with development time and saturates, which we model with first-order growth and normalise to
                normal development:
              </p>
              <Eq n={E()}>
                <V>γ</V>(<V>t</V>) = <V>γ</V><sub>∞</sub>(1 − <V>e</V><sup>−<V>t</V>/<V>τ</V></sup>), &nbsp;&nbsp; <V>τ</V> = 180 s
                &nbsp;&nbsp;⇒&nbsp;&nbsp; <V>g</V> = <Frac n={<>1 − <V>e</V><sup>−<V>t</V>/<V>τ</V></sup></>} d={<>1 − <V>e</V><sup>−1</sup></>} /> = 0.89, 1, 1.12, 1.25
              </Eq>
              <Eq n={E()}>
                <V>D</V>′<sub><V>i</V></sub>(log <V>H</V>) = <V>g</V> · <V>D</V><sub><V>i</V></sub>(log <V>H</V> + Δ) + <V>f</V>,
                &nbsp;&nbsp; Δ = 0.20 <V>n</V> (push) or 0.15 <V>n</V> (pull), &nbsp; <V>f</V> = 0.03 <V>n</V> (push only)
              </Eq>
              <Where rows={[
                [<V>n</V>, "stops of push (+1, +2) or pull (−1)"],
                [<V>Δ</V>, "toe speed in log exposure: a push gains about 2/3 stop per stop, a pull gives back 1/2 stop"],
                [<V>f</V>, "added fog density per stop of push"],
              ]} />
              <p>
                Pushed film is rated faster, so the camera gives it 2<sup>−<V>n</V></sup> of the light. The lab then times the print on the
                processed grey card, so overall brightness holds while shadows thin and contrast rises (push), or shadows open and contrast
                falls (pull).
              </p>
              <div className="tp-figs">
                <figure className="tp-fig"><GammaChart /><figcaption>The growth model through Kodak's four ECN-2 times.</figcaption></figure>
                <figure className="tp-fig"><DevelopDiagram /><figcaption>The push/pull transform applied to the green-layer datasheet curve, for illustration. In the engine it acts on the unmixed layer curves.</figcaption></figure>
              </div>
              <Note>Development is one curve-wide gain, a toe shift and fog, fitted to published times rather than measured per stock. Real pushing also changes grain and colour balance unevenly between layers.</Note>
            </Section>

            <Section id="print" n={5} title="Print stage">
              <p>
                The developed negative transmits light by its dye densities plus its orange base. Printer light passes through it onto print
                stock. The lamp is three bands split from the Academy printing-density reference lamp; their strengths are solved so the
                negative's grey card lands exactly on the print's aim exposure (upstream <Code>compute_printer_light</Code>):
              </p>
              <Eq n={E()}>
                <V>T</V><sub>neg</sub>(λ) = 10<sup>−(Σ<sub><V>i</V></sub> <V>D</V><sub><V>i</V></sub> <V>ε</V><sub><V>i</V></sub>(λ) + <V>D</V><sub>min</sub>(λ))</sup>
              </Eq>
              <Eq n={E()}>
                <V>E</V><sub><V>k</V></sub> = <V>G</V> · Σ<sub>λ</sub> <V>L</V>(λ) <V>T</V><sub>neg</sub>(λ) <V>S</V><sup>p</sup><sub><V>k</V></sub>(λ) + <V>F</V><sup>p</sup><sub><V>k</V></sub>,
                &nbsp;&nbsp; <V>L</V>(λ) = Σ<sub><V>j</V></sub> <V>a</V><sub><V>j</V></sub><V>P</V><sub><V>j</V></sub>(λ)
              </Eq>
              <Where rows={[
                [<><V>ε</V><sub><V>i</V></sub>(λ)</>, "spectral density of dye i per unit amount"],
                [<><V>S</V><sup>p</sup><sub><V>k</V></sub></>, "print layer k's spectral sensitivity"],
                [<><V>a</V><sub><V>j</V></sub></>, "lamp strengths: a 3 × 3 solve so the grey card exposes each print layer to its aim × 2^(lights)"],
                [<V>G</V>, "print exposure gain, 1 unless bleach bypass re-times the print"],
              ]} />
              <p>
                Print density follows the print's own curve, and the print is projected under a 6500 K lamp (a smooth spectrum from the CCT,
                via Kang et al.'s CCT-to-xy fit). Integrating against the colour-matching functions gives XYZ:
              </p>
              <Eq n={E()}>
                <V>XYZ</V> = Σ<sub>λ</sub> <V>C</V>(λ) <V>L</V><sub>proj</sub>(λ) · 10<sup>−(Σ<sub><V>k</V></sub> <V>D</V><sup>p</sup><sub><V>k</V></sub> <V>ε</V><sup>p</sup><sub><V>k</V></sub>(λ) + <V>D</V><sup>p</sup><sub>min</sub>(λ) + <V>D</V><sub>Ag</sub>)</sup>
              </Eq>
              <h3>Printer points</h3>
              <p>
                A timer's point is 1/12 stop of printer light, about 0.025 log E. Print density moves all three lamps; red, green and blue
                trims move one each (more red light prints more cyan, and so on):
              </p>
              <Eq n={E()}>
                <V>l</V><sub><V>k</V></sub> = <V>l</V><sub><V>k</V></sub><sup>look</sup> + <Frac n={<><V>p</V><sub>density</sub> + <V>p</V><sub><V>k</V></sub></>} d="12" /> &nbsp;stops, &nbsp;&nbsp; gain 2<sup><V>l</V><sub><V>k</V></sub></sup>
              </Eq>
              <h3>Pre-flash and bleach bypass</h3>
              <p>
                Pre-flash adds a uniform exposure before development, so it acts through the stock's toe. On the negative it is up to 10% of
                the grey card's exposure at full strength, which lifts and softens the print's shadows. On the print it is up to 5%; since the
                least exposed areas of a print are the scene's highlights, it veils the brightest whites. The printer light then supplies only
                the rest of the grey card's exposure.
              </p>
              <p>
                Bleach bypass leaves developed silver in the print beside the dye. Silver is spectrally neutral and forms where dye forms:
              </p>
              <Eq n={E()}>
                <V>D</V><sub>Ag</sub> = 0.4 · <V>b</V> · mean<sub><V>k</V></sub>(<V>D</V><sup>p</sup><sub><V>k</V></sub>)
              </Eq>
              <p>
                Dense areas get denser and a grey veil lowers saturation, most in the shadows. A 40-step bisection on <V>G</V> re-times the
                print so mid grey still projects at the same luminance.
              </p>
              <h3>Scan path, slides and display</h3>
              <p>
                Lab scans measure Academy printing density instead of printing. The inversion is a per-stock root-polynomial fit (degree 1,
                six terms, exposure-invariant; Finlayson et al. 2015) on the ColorChecker plus a ring of Rec.709 hues. Upstream fits a 3 × 3
                matrix; that turned blue skies lavender here, which is why we deviate. Slide and instant films are projected directly, with
                clear film as display white.
              </p>
              <p>
                Finally an exposure-dependent grey balance is applied: Kinora measures what a grey card becomes from −12 to +10 stops and
                builds a Bradford (von Kries) correction indexed by output luminance. At the grey card it is complete, as a timer or scanner
                operator would balance it; away from it, 75% of the stock's colour drift is removed and 25% kept as crossover.
                Then chroma is scaled in OkLab per stock, XYZ goes to linear sRGB, out-of-range colours are compressed toward the channel
                maximum with luminance restored, and the result is sRGB-encoded. Scans get a soft <V>x</V>/(<V>x</V> + 1) highlight roll-off.
              </p>
              <Note>Printer trims are left out of the grey-balance measurement on purpose, so a trim stays a visible cast. The display stage then adds each look's own finishing (hue bends, toe and shoulder), which is a creative choice on top of the simulation.</Note>
            </Section>

            <Section id="grain" n={6} title="Grain">
              <p>
                Grain is added in density, per dye layer, after the look (<Code>renderer.ts</Code>). For each layer of the rendered picture,
                <V> D</V> = −log<sub>10</sub> <V>T</V>, and:
              </p>
              <Eq n={E()}>
                <V>D</V>′ = <V>D</V> + <V>σ</V><V>n</V> + ½ ln 10 · <V>σ</V>², &nbsp;&nbsp; <V>σ</V> = 0.1 · <V>g</V> · <V>z</V> · √(<V>D</V> + 0.06)
              </Eq>
              <Where rows={[
                [<V>n</V>, "a zero-mean, roughly unit-variance noise field: three octaves of value noise per layer, mostly shared between layers"],
                [<V>g</V>, "the Grain amount"],
                [<V>z</V>, "zone weight blending the shadow, midtone and highlight controls by luminance"],
                ["½ ln 10 σ²", "keeps the mean of 10^−D unchanged, so grain does not brighten or darken the picture"],
              ]} />
              <p>
                Particle size is a fraction of the frame's long edge set by gauge (65 mm 0.045%, 35 mm 0.08%, 16 mm 0.16%, 8 mm 0.3%),
                so previews and full-resolution exports match. The blue-sensitive layer's grain is 1.35× larger and the red layer's 0.9×. Dense
                areas mix in a coarser octave. A <i>crystal</i> mode instead places dye clouds per cell with a Poisson count proportional to
                density and multiplies density by the cloud field over its expectation. Print grain is a second, finer field that ignores gauge.
                Grain is reseeded every video frame.
              </p>
              <Note>Grain is applied to the final picture's density, not inside the simulated negative before printing, and its statistics are tuned by eye rather than fitted to RMS granularity data. A particle model is planned (see What's next).</Note>
            </Section>

            <Section id="halation" n={7} title="Halation and scatter">
              <p>
                Scatter happens before the film forms the image, so it runs in linear light on the input, before the look's LUT. Halation's
                source is the frame downsampled 4× with only bright light kept (a smoothstep from 0.42 to 0.95 luminance), blurred with a
                separable Gaussian twice: a wide one for red and a narrower one for green and blue.
              </p>
              <Eq n={E()}>
                <V>c</V> += 2.6 · <V>h</V> · <V>w</V> · (<V>B</V><sub>σ</sub>·<V>t</V><sub>r</sub>, <V>B</V><sub>0.45σ</sub>·<V>t</V><sub>g</sub>, <V>B</V><sub>0.45σ</sub>·<V>t</V><sub>b</sub>),
                &nbsp;&nbsp; <V>σ</V> = (0.004 + 0.016 <V>r</V>) × long edge
              </Eq>
              <Where rows={[
                [<V>B</V>, "luminance of the blurred highlight copy"],
                [<V>t</V>, "halation tint (red-orange by default, adjustable hue)"],
                [<V>w</V>, "spill weight 1 − 0.8·smoothstep(0.35, 0.9, luminance): glow shows where light lands on darker surroundings"],
                [<><V>h</V>, <V> r</V></>, "Halation amount and radius"],
              ]} />
              <p>
                Bloom (veiling glare) mixes a 5%-of-frame blur of the whole picture. Irradiation, resolution (an MTF blur sized by gauge) and
                acutance (edge contrast pushed in log space) share one ring of samples. Diffusion filters are neutral, unlike halation: <i>mist</i>
                lets lights bleed into darker neighbours only, <i>glow</i> is broader and lowers highlight contrast.
              </p>
              <Note>Each scatter is a single Gaussian. Real halation is light reflected at the base–air interface (or a missing anti-halation layer) and re-entering the red-sensitive layer, with a ring-shaped profile and repeated bounces.</Note>
            </Section>

            <Section id="leaks" n={8} title="Light leaks">
              <p>
                Two kinds, both added after the look in display-linear light with a screen blend, 1 − (1 − <V>c</V>)(1 − <V>a</V>):
              </p>
              <ul className="tp-list">
                <li><b>Glow.</b> A warm wash, colour (1, 0.45, 0.12), falling off as exp(−3.5 <V>d</V>²) from a point near an edge.</li>
                <li>
                  <b>Edge burn.</b> End-of-roll fogging along one edge. Its reach wanders slowly along the edge, and its front breaks into
                  feathery fingers made of two scales of fractal noise. Exposure maps to colour the way weak and strong fogging prints: a narrow
                  band of red, a short run through orange and yellow, then a creamy white where the edge burns out. The shape is fixed per
                  shot and only drifts in video if you ask it to.
                </li>
              </ul>
              <Note>A leak should be extra exposure on the negative, developed and printed with the rest. Here it is painted over the result, so it does not take on the stock's colour response. That is the last item under What's next.</Note>
            </Section>

            <Section id="skin" n={9} title="Skin">
              <p>Three tools, from a pure colour transform to per-image adaptation (<Code>skin.ts</Code>, <Code>skincore.ts</Code>):</p>
              <ul className="tp-list">
                <li>
                  <b>Skin line (in the LUT).</b> Colours near the vectorscope skin line, OkLab hue 55.5°, are pulled toward a target
                  hue <V>h</V>* = 55.5° + 9° · warmth, inside a hue band of σ = 18° + 24° · range. The squeeze is monotone in hue, so the LUT
                  never folds; chroma above a believable skin level is compressed; greys, very dark and very bright tones and vivid colours are
                  spared. Being colour only, it travels in every LUT export.
                </li>
                <li>
                  <b>Protect (in the renderer).</b> A skin likelihood is computed from the source rendered neutral, before the look, then blurred
                  (σ ≈ 0.6% of the long edge) and gated per pixel so it never spills onto eyes, hair or background. Inside the mask <V>m</V>:
                </li>
              </ul>
              <Eq n={E()}>
                <V>L</V>′ = <V>L</V><sub>look</sub>, &nbsp;&nbsp;
                (<V>a</V>′, <V>b</V>′) = mix( (<V>a</V>, <V>b</V>)<sub>look</sub>, (<V>a</V>, <V>b</V>)<sub>src</sub> · <Frac n={<>min(<V>C</V><sub>src</sub>, 1.5 <V>C</V><sub>look</sub>)</>} d={<><V>C</V><sub>src</sub></>} />, <V>p</V> · <V>m</V> )
              </Eq>
              <p>
                The look keeps its tone, part of the source's skin colour comes back, and the 1.5× cap keeps muted and black-and-white
                looks muted. <b>Auto balance</b> measures the masked skin's mean hue after the look on a small copy (or five frames of a clip,
                pooled, so it cannot flicker) and rotates it toward the line by the chosen strength.
              </p>
              <Note>The detector is a hand-tuned OkLab hue, chroma and lightness model, not a learned segmenter. Protect and auto balance depend on where faces are, so no LUT can carry them; in another app you need its own qualifier.</Note>
            </Section>

            <Section id="export" n={10} title="LUT export and validation">
              <p>
                Rec.709 exports bake the whole colour path into a 33³ (or 65³) <Code>.cube</Code> with display sRGB in and out. Camera-log
                exports go from log code values straight to Rec.709 / Gamma 2.4 (BT.1886):
              </p>
              <Eq n={E()}>
                LUT(<V>v</V>) = enc<sub>2.4</sub>( film( <V>M</V><sub>gamut→709</sub> <V>f</V><sup>−1</sup>(<V>v</V>) · 2<sup><V>EV</V></sup> · <V>w</V><sub>WB</sub> ) ), &nbsp;&nbsp;
                enc<sub>2.4</sub>(<V>x</V>) = (srgb<sup>−1</sup>(<V>x</V>))<sup>1/2.4</sup>
              </Eq>
              <p>
                <strong>Resolve colour management.</strong> Those LUTs suit a DaVinci YRGB project. In DaVinci YRGB Color Managed with a
                DaVinci WG/Intermediate timeline, Resolve applies its own output transform after the nodes, so the Color Managed export
                inverts it. With Output DRT None that transform is plain maths, DaVinci Intermediate decode, the DWG → Rec.709 matrix
                (both D65, so no chromatic adaptation) and Gamma 2.4, and its inverse is exact:
              </p>
              <Eq n={E()}>
                LUT<sub>DWG</sub>(<V>v</V>) = DI( <V>M</V><sub>709→DWG</sub> · LUT<sub>709</sub>(<V>v</V>)<sup>2.4</sup> ), &nbsp;&nbsp;
                <V>M</V><sub>DWG→709</sub> = [1.8986 −0.7922 −0.1064; −0.1689 1.4890 −0.3200; −0.1215 −0.3157 1.4372]
              </Eq>
              <p>
                DWG primaries, the matrix and the DaVinci Intermediate curve match Blackmagic's DWG/Intermediate white paper and
                colour-science 0.4.7; the round trip agrees to 10<sup>−12</sup>. Rec.709 lies inside DWG, so the output never goes negative.
                The result is display-referred SDR: white is 100 nits, with nothing above it for HDR.
              </p>
              <p>
                For Resolve's free version there is a node kit: the log LUTs plus a node tree (balance, LUT, a screened halation layer,
                vignette) built only from free tools. Texture never goes into a LUT.
              </p>
              <h3>Round-trip test</h3>
              <p>
                The validation kit renders a 1920 × 1080 chart with the engine: a 21-step grey ramp, 24 colour-checker patches, 12 skin tones,
                12 full and 12 soft hues (81 patches), and three gradients for banding. You apply a kit LUT in Resolve, CapCut or on the iPhone
                and export a still. <Code>scripts/validate-roundtrip.ts</Code> finds the chart, aligns it on patch edges and compares every patch
                with Kinora's own result in CIEDE2000:
              </p>
              <Eq n={E()}>
                PASS ⇔ mean ΔE<sub>00</sub> ≤ 1 &nbsp;and&nbsp; max ΔE<sub>00</sub> ≤ 3
              </Eq>
              <div className="tp-tablewrap">
                <table className="kn-table tp-table">
                  <caption>Self-test, with ffmpeg's lut3d standing in for the editing app</caption>
                  <thead><tr><th scope="col">Case</th><th scope="col">Expected</th><th scope="col">Mean</th><th scope="col">Max</th></tr></thead>
                  <tbody>
                    {[
                      ["K-1, 16-bit TIFF, letterboxed", "pass", "0.01", "0.03"],
                      ["K-1, trilinear interpolation, 8-bit PNG", "pass", "0.48", "1.42"],
                      ["K-1 on the DaVinci Intermediate chart", "pass", "0.00", "0.01"],
                      ["K-1 as H.264 video", "pass", "0.62", "1.79"],
                      ["K-1 as a Display P3 JPEG", "pass", "0.67", "2.87"],
                      ["Shown at gamma 2.2 instead of 2.4", "fail", "2.11", "3.13"],
                      ["Full range squeezed to 16–235", "fail", "2.60", "–"],
                      ["No LUT applied", "fail", "9.62", "–"],
                      ["Color Managed: DWG LUT, then Resolve's output (DRT None)", "pass", "0.01", "0.25"],
                      ["Color Managed: Teal & Orange, trilinear, 8-bit PNG", "pass", "0.54", "1.56"],
                      ["Color Managed: tone mapping left on (approximate DaVinci DRT)", "fail", "1.78", "6.96"],
                      ["Color Managed: Simple-project LUT used (converted twice)", "fail", "18.90", "35.67"],
                      ["Color Managed LUT in a DaVinci YRGB project", "fail", "19.85", "32.07"],
                      ["Color Managed: chart left tagged Rec.709", "fail", "23.67", "35.71"],
                    ].map(r => <tr key={r[0]}><th scope="row">{r[0]}</th><td>{r[1]}</td><td>{r[2]}</td><td>{r[3]}</td></tr>)}
                  </tbody>
                </table>
              </div>
              <p>
                On a failure it names the likely cause: LUT missing or at partial strength, video versus full levels, a gamma mismatch,
                brightness, a cast on the greys, saturation, a hue rotation, clipping or banding. For the Color Managed chart it first simulates the
                usual set-up mistakes and names the one that matches; DaVinci tone mapping isn't published, so it is modelled approximately (a
                hue-preserving shoulder above 18% grey that puts 100-nit white near 61 nits). The kit also reports how closely each
                <Code>.cube</Code> follows the engine: Rec.709 cubes mean ≤ 0.05, worst ≤ 0.4; log cubes mean 0.1 to 0.5, worst 17.9 on a
                100%-saturated green through DaVinci Intermediate, where the look changes faster than a 65-point grid can follow.
              </p>
              <p>
                Two more checks compare against real film: a scorer for phone shots paired with lab scans of the same scenes (ΔE00 per chart
                square and over matching areas, plus a plain-words comparison of tone and colour), and a blind A/B vote with an exact binomial test.
              </p>
            </Section>

            <Section id="next" n={11} title="What's next: the physical-engine upgrade">
              <p>Planned, not shipped. Each item replaces one of the approximations above.</p>
              <dl className="tp-next">
                <div><dt>Spectral upsampling</dt><dd>Compare the smooth NNLS spectra with energy-conserving methods such as Mallett and Yuksel's spectral primary decomposition (2019) and Jakob and Hanika's low-dimensional sigmoid space (2019), and measure how much the choice changes metameric colours on film.</dd></div>
                <div><dt>DIR couplers</dt><dd>Model development-inhibitor-releasing couplers: development in one layer releases inhibitors that diffuse into its neighbours and into adjacent areas. This gives inter-image colour effects and edge effects that the current fixed masking matrix cannot.</dd></div>
                <div><dt>Particle-based grain</dt><dd>Render grain from a Boolean model of developed grains, following Newson, Delon and Galerne (2017), inside the negative and print, with granularity checked against datasheet RMS values.</dd></div>
                <div><dt>Multi-bounce halation</dt><dd>Replace the Gaussian with a point-spread function from repeated reflections in the base, attenuated per pass by the anti-halation layer, giving the ring profile real halation has.</dd></div>
                <div><dt>Diffusion filter families</dt><dd>Measured-shape families for mist, glow, net and low-contrast filters at several strengths, applied in scene light before the film.</dd></div>
                <div><dt>Leaks as exposure</dt><dd>Inject light leaks and edge burns as added exposure on the negative, so they are developed and printed by the stock like everything else.</dd></div>
              </dl>
            </Section>

            <Section id="references" n={12} title="References">
              <ol className="tp-refs">
                <li><a href="https://github.com/JanLohse/spectral_film_lut" target="_blank" rel="noopener noreferrer">J. Lohse, <i>spectral_film_lut</i></a>, MIT licence. Source of the converted film data and the simulation chain Kinora ports.</li>
                <li>Eastman Kodak. Technical data sheets for VISION3 colour negative films and VISION colour print film 2383; <i>Processing Kodak Motion Picture Films, Module 7: Process ECN-2</i> (push and pull times).</li>
                <li>I. Mallett, C. Yuksel. "Spectral Primary Decomposition for Rendering with sRGB Reflectance." Eurographics Symposium on Rendering, 2019. (Planned.)</li>
                <li>W. Jakob, J. Hanika. "A Low-Dimensional Function Space for Efficient Spectral Upsampling." Computer Graphics Forum 38(2), 2019. (Planned.)</li>
                <li>A. Newson, J. Delon, B. Galerne. "A Stochastic Film Grain Model for Resolution-Independent Rendering." Computer Graphics Forum 36(8), 2017. (Planned.)</li>
                <li><a href="https://www.colour-science.org/" target="_blank" rel="noopener noreferrer">Colour Developers, <i>colour-science</i></a> 0.4.7. Used to verify the log curves and gamut matrices.</li>
                <li>G. Sharma, W. Wu, E. Dalal. "The CIEDE2000 Color-Difference Formula: Implementation Notes, Supplementary Test Data, and Mathematical Observations." Color Research &amp; Application 30(1), 2005.</li>
                <li>G. Finlayson, M. Mackiewicz, A. Hurlbert. "Color Correction Using Root-Polynomial Regression." IEEE Transactions on Image Processing 24(5), 2015.</li>
                <li>B. Ottosson. "A perceptual color space for image processing" (OkLab), 2020.</li>
                <li>C. Lawson, R. Hanson. <i>Solving Least Squares Problems.</i> Prentice-Hall, 1974.</li>
                <li>B. Kang et al. "Design of advanced color temperature control system for HDTV applications." Journal of the Korean Physical Society 41(6), 2002.</li>
                <li>Academy of Motion Picture Arts and Sciences. ACES printing density (ADX) and SMPTE ST 2065-3.</li>
                <li>Camera makers' log specifications: Blackmagic Design, Sony, ARRI, Panasonic, RED, Canon, Fujifilm, Nikon and Apple white papers, as listed in <Code>logspaces.ts</Code>.</li>
              </ol>
              <p className="tp-back">
                <Link href="/" className="kn-link">Back to Kinora</Link>
                <Link href="/develop" className="kn-link">Open Develop</Link>
              </p>
            </Section>
          </article>
        </div>
      </main>
      <Footer />
    </>
  );
}
