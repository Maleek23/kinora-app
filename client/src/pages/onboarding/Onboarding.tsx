import { useEffect, useMemo, useRef, useState } from "react";
import { SkinPicks } from "@/components/layout/Appearance";
import { useLocation, useSearch } from "wouter";
import { Camera, Check, ChevronLeft, Eye, Images, Upload } from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { LOOKS, DEFAULT_PARAMS } from "@/lib/lab/pipeline";
import { gallery } from "@/lib/lab/gallery";
import { decodeTo } from "@/lib/lab/pairs";
import { hideWebPurchases, isNativeApp } from "@/lib/native/platform";
import { TIER_CONFIG, annualSavingPercent, formatUsd } from "@shared/tiers";
import { pinLooks, readFirstRun, writeFirstRun, type Editor, type FirstRun, type Lang, type Shoot } from "@/lib/firstrun";
import { lookCode, lookTitle } from "@/pages/lab/develop/film";
import { FilmShelf } from "@/pages/lab/develop/FilmShelf";
import type { SourcePixels } from "@/pages/lab/develop/thumbs";
import { KinoraMark } from "@/components/brand/KinoraMark";
import { DarkroomLanding } from "./DarkroomLanding";
import { SAMPLES, VIBE, useRender, useSample, type SampleKey } from "./samples";
import { haptic } from "@/lib/motion";

type Screen = "landing" | "splash" | "carousel" | "stepper" | "personal" | "primers";
const SCREENS: Screen[] = ["landing", "splash", "carousel", "stepper", "personal", "primers"];
const nameOf = (id: string) => LOOKS.find((l) => l.id === id)?.name ?? id;

/**
 * Onboarding (/start; docs/design/prototype: landing → splash → carousel →
 * stepper → personalize → permission primers → Home). Every frame is one of
 * Kinora's sample originals, or your own photo, developed live by the engine.
 * Progress is kept on this device, so signing in mid-way picks up where you were.
 */
export default function Onboarding() {
  const [, navigate] = useLocation();
  const search = new URLSearchParams(useSearch());
  const { user } = useAuth();
  const saved = useMemo(() => readFirstRun(), []);
  const [screen, setScreen] = useState<Screen>(() => (SCREENS as string[]).includes(search.get("s") ?? "") ? (search.get("s") as Screen) : "landing");
  const [step, setStep] = useState(() => Math.min(4, Math.max(1, Number(search.get("step")) || 1)));
  const [card, setCard] = useState(0);
  const [vibe, setVibe] = useState<number[]>(() => VIBE.map((v, i) => (saved.vibe.includes(v[1]) ? i : -1)).filter((i) => i >= 0));
  const [extra, setExtra] = useState<string[]>([]); // looks added from the film shelf
  const [shelf, setShelf] = useState(false);
  const [plan, setPlan] = useState<FirstRun["plan"]>(saved.plan === "free" ? "plus" : saved.plan);
  const [billing, setBilling] = useState<FirstRun["billing"]>(saved.billing);
  const [shoot, setShoot] = useState<Shoot[]>(saved.shoot);
  const [editors, setEditors] = useState<Editor[]>(saved.editors);
  const [lang, setLang] = useState<Lang>(saved.lang ?? (typeof navigator !== "undefined" && /^ja\b/i.test(navigator.language) ? "ja" : "en"));
  const [primer, setPrimer] = useState(0);
  const [perms, setPerms] = useState<FirstRun["perms"]>(saved.perms);

  // While onboarding is open, the app's tab bar steps aside
  useEffect(() => { document.body.dataset.focusTool = "1"; return () => { delete document.body.dataset.focusTool; }; }, []);
  useEffect(() => { document.title = "Welcome · Kinora"; return () => { document.title = "Kinora"; }; }, []);

  /** Looks the vibe points to, most picked first. */
  const top = useMemo(() => {
    const count = new Map<string, number>();
    for (const i of vibe) count.set(VIBE[i][1], (count.get(VIBE[i][1]) ?? 0) + 1);
    for (const id of extra) count.set(id, (count.get(id) ?? 0) + 1);
    const out = [...count.keys()].sort((a, b) => count.get(b)! - count.get(a)!);
    return out.length ? out.slice(0, 4) : ["film-500t", "film-g200", "kinora-k1"];
  }, [vibe, extra]);

  // Keep progress on this device as it happens
  useEffect(() => { writeFirstRun({ vibe: top, shoot, editors, lang, plan, billing, perms }); }, [top, shoot, editors, lang, plan, billing, perms]);

  const go = (s: Screen) => { setScreen(s); window.scrollTo(0, 0); };
  const finish = (skipped = false) => {
    writeFirstRun({ done: true, ...(skipped ? {} : { vibe: top }) });
    if (!skipped) pinLooks(top.slice(0, 3));
    haptic([10, 60, 20]);
    const buy = !skipped && plan !== "free" && !hideWebPurchases();
    navigate(buy ? "/upgrade" : "/", { replace: true });
  };

  if (screen === "landing") return <DarkroomLanding signIn={!user} onStart={() => go("splash")} onOpenApp={() => finish(true)} />;
  if (screen === "splash") return <Splash onNext={() => go("carousel")} />;
  if (screen === "carousel") return <Carousel card={card} setCard={setCard} onSkip={() => { setStep(1); go("stepper"); }} onDone={() => { setStep(1); go("stepper"); }} />;
  if (screen === "personal") {
    return (
      <Frame field="warm" eyebrow="Make it yours" onBack={() => { setStep(4); go("stepper"); }} right={<button type="button" className="kob-link" onClick={() => go("primers")}>Skip</button>}>
        <h2 className="dk-serif kob-h2">What do you shoot with?</h2>
        <p className="kob-p">Kinora sets up the right LUT targets for you. You can change these later.</p>
        <Chips label="I shoot with" multi options={["iPhone", "Android", "DJI", "Camera"]} value={shoot} onChange={(v) => setShoot(v as Shoot[])} />
        <Chips label="I edit in" multi options={["CapCut", "Resolve", "Premiere", "Final Cut", "LumaFusion"]} value={editors} onChange={(v) => setEditors(v as Editor[])} />
        <div className="kob-field-g"><span className="dk-flabel kob-flabel">Pick your style</span><SkinPicks /></div>
        <Chips label="Language" options={["en", "ja"]} labels={{ en: "English", ja: "日本語" }} value={[lang]} onChange={(v) => setLang((v[0] ?? "en") as Lang)} />
        <p className="dk-fine">Language: Japanese labels appear where Kinora has them today; a full translation is on the way.</p>
        <button type="button" className="kob-btn is-white kob-next" onClick={() => go("primers")} data-testid="ob-personal-next">Continue</button>
      </Frame>
    );
  }
  if (screen === "primers") {
    return <Primers index={primer} perms={perms}
      onAnswer={(id, v) => { setPerms((p) => ({ ...p, [id]: v })); if (primer + 1 >= PRIMERS.length) finish(); else setPrimer(primer + 1); }}
      onSkip={() => finish()} />;
  }

  // ---- the four-step setup (three in the iPhone app, which sells nothing: App Store 3.1.1) ----
  const sells = !hideWebPurchases();
  const steps: [string, string][] = [["Pick your vibe", "3 or more"], ["Try it on a photo", "Real render"], ["Account", "Optional"], ...(sells ? [["Choose plan", "Free to start"] as [string, string]] : [])];
  const afterAccount = () => (sells ? setStep(4) : go("personal"));
  return (
    <Frame field="warm" eyebrow={`Step ${Math.min(step, steps.length)} of ${steps.length}`}
      onBack={() => (step > 1 ? setStep(step - 1) : go("carousel"))}
      right={<button type="button" className="kob-link" onClick={() => finish(true)} data-testid="ob-skip">Skip</button>}>
      <ol className="kob-steps" aria-label="Setup steps">
        {steps.map(([t, s], k) => (
          <li key={t} className={`kob-stepc dk-glass${k + 1 < step ? " is-done" : ""}${k + 1 === step ? " is-now" : ""}`} aria-current={k + 1 === step ? "step" : undefined}>
            <span className="kob-stepn">{k + 1 < step ? <Check aria-hidden /> : k + 1}</span><span><b>{t}</b><small>{s}</small></span>
          </li>
        ))}
      </ol>

      {step === 1 && <>
        <h2 className="dk-serif kob-h2">Pick your vibe</h2>
        <p className="kob-p">Tap at least three frames you'd want to have shot. Each one is rendered by Kinora's engine right now.</p>
        <div className="kob-vibe" role="group" aria-label="Frames to pick">
          {VIBE.map(([s, l], i) => <VibeTile key={i} sample={s} look={l} on={vibe.includes(i)}
            onClick={() => { setVibe((v) => (v.includes(i) ? v.filter((x) => x !== i) : [...v, i])); haptic(5); }} />)}
        </div>
        <p className="kob-guess" aria-live="polite">{vibe.length + extra.length < 3 ? `${vibe.length + extra.length} of 3 picked` : `We think you'll like ${top.slice(0, 3).map((id) => lookTitle(nameOf(id))).join(", ")}…`}</p>
        <button type="button" className="kob-link" onClick={() => setShelf(true)}>Or pick by film stock</button>
        <ShelfForVibe open={shelf} onOpenChange={setShelf} onPick={(id) => setExtra((e) => (e.includes(id) ? e : [...e, id]))} />
        <button type="button" className="kob-btn is-dark kob-next" disabled={vibe.length + extra.length < 3} onClick={() => setStep(2)} data-testid="ob-next">Continue</button>
      </>}

      {step === 2 && <TryOnPhoto top={top} onNext={() => (user ? afterAccount() : setStep(3))} />}

      {step === 3 && <>
        <h2 className="dk-serif kob-h2">Your account</h2>
        <p className="kob-p">An account keeps your plan and purchases, and lets you use Look Lab. Photos and looks stay on this device either way. You can do this later.</p>
        {user ? (
          <div className="kob-note dk-glass"><Check aria-hidden /><span><b>Signed in</b> as {user.email}</span></div>
        ) : (
          <button type="button" className="kob-btn is-dark kob-next" onClick={() => navigate(`/auth?next=${encodeURIComponent("/start?s=stepper&step=4")}`)} data-testid="ob-create-account">Create an account or log in</button>
        )}
        <button type="button" className="kob-link" onClick={afterAccount} data-testid="ob-no-account">{user ? "Continue" : "Continue without an account"}</button>
      </>}

      {step === 4 && !sells && <SkipTo go={() => go("personal")} />}
      {step === 4 && sells && <>
        <h2 className="dk-serif kob-h2">Choose your plan</h2>
        <div className="dk-seg kob-bill" role="radiogroup" aria-label="Billing" style={{ "--n": 2, "--i": billing === "year" ? 1 : 0 } as React.CSSProperties}>
          <span className="dk-seg-i" aria-hidden="true" />
          <button type="button" role="radio" aria-checked={billing === "month"} onClick={() => setBilling("month")}>Monthly</button>
          <button type="button" role="radio" aria-checked={billing === "year"} onClick={() => setBilling("year")}>Yearly · save {annualSavingPercent("plus")}%</button>
        </div>
        <div className="kob-plans" role="radiogroup" aria-label="Plan">
          {(["free", "plus", "pro"] as const).map((id) => {
            const t = TIER_CONFIG[id], y = billing === "year";
            const price = id === "free" ? "$0" : formatUsd(y ? t.priceYearly : t.priceMonthly);
            const per = id === "free" ? "" : y ? "/yr" : "/mo";
            const note = id === "free" ? "Forever" : y ? `${formatUsd(Math.round((t.priceYearly / 12) * 100) / 100)} a month, billed yearly` : "Billed monthly";
            return (
              <button key={id} type="button" role="radio" aria-checked={plan === id} className={`kob-plan dk-glass${id === "plus" ? " is-hi" : ""}`} onClick={() => setPlan(id)} data-testid={`ob-plan-${id}`}>
                <span className="kob-plan-h"><b>{t.displayName}</b><span><b>{price}</b><i>{per}</i></span></span>
                <small>{note}</small>
                <ul>{t.features.slice(0, 3).map((f) => <li key={f}>{f}</li>)}</ul>
              </button>
            );
          })}
        </div>
        <button type="button" className="kob-btn is-amber kob-next" onClick={() => go("personal")} data-testid="ob-plan-next">
          {plan === "free" ? "Continue with Free" : `Continue with ${TIER_CONFIG[plan].displayName}`}
        </button>
        <button type="button" className="kob-link" onClick={() => { setPlan("free"); go("personal"); }}>Maybe later</button>
        <p className="dk-fine">{plan === "free" ? "No card needed." : "You'll check out on the Plans page when setup is done. Prices in US dollars."}</p>
      </>}
    </Frame>
  );
}

/** Coming back from sign-in to step 4 in the iPhone app (no plan step there): carry on to personalize. */
function SkipTo({ go }: { go: () => void }) {
  useEffect(() => { go(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}

// ---------------------------------------------------------------- screens

function Frame({ field, eyebrow, onBack, right, children }: { field: "warm" | "safelight" | "dark"; eyebrow: string; onBack?: () => void; right?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className={`kob${field === "warm" ? "" : " is-dark"}`}>
      <div className={`kob-field is-${field}`} aria-hidden="true" />
      <div className="kob-scroll">
        <header className="kob-hrow">
          {onBack ? <button type="button" className="dk-ibtn dk-glass" onClick={onBack} aria-label="Back"><ChevronLeft /></button> : <span />}
          <span className="dk-eyebrow-c">{eyebrow}</span>
          {right ?? <span />}
        </header>
        {children}
      </div>
    </div>
  );
}

function Splash({ onNext }: { onNext: () => void }) {
  useEffect(() => { const t = setTimeout(onNext, matchMedia("(prefers-reduced-motion: reduce)").matches ? 900 : 2200); return () => clearTimeout(t); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="kob is-dark kob-splash" role="button" tabIndex={0} aria-label="Kinora. Tap to continue" onClick={onNext} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") onNext(); }} data-testid="ob-splash">
      <div className="kob-field is-safelight" aria-hidden="true" />
      <div className="kob-splash-c">
        <div className="kob-mark" aria-hidden="true"><KinoraMark size={104} /></div>
        <span className="kob-splash-w">KINORA</span>
        <span className="kob-splash-s">Film lab</span>
      </div>
    </div>
  );
}

const SLIDES = [
  { h: "Shoot it like film", p: "Pick a stock before you shoot. Every frame counts down on the LCD." },
  { h: "Develop with real film science", p: "Kinora's engine simulates a negative and a print. Hold to compare with your original." },
  { h: "Take the look to your editor", p: "One tap turns the look into a LUT for CapCut, Resolve, Apple Log or DJI D-Log M." },
  { h: "Make a look of your own", p: "Give Look Lab a still you love. It learns the look and you can use it everywhere." },
];

function Carousel({ card, setCard, onSkip, onDone }: { card: number; setCard: (n: number) => void; onSkip: () => void; onDone: () => void }) {
  const car = useRef<HTMLDivElement>(null);
  const scrollTo = (k: number) => { const el = car.current; if (!el) return; const n = Math.max(0, Math.min(SLIDES.length - 1, k)); setCard(n); el.scrollTo({ left: n * el.clientWidth, behavior: "smooth" }); };
  return (
    <div className="kob is-dark kob-car-wrap" data-testid="ob-carousel">
      <div className="kob-field is-dark" aria-hidden="true" />
      <header className="kob-hrow kob-car-top"><span className="dk-eyebrow-c">{card + 1} / {SLIDES.length}</span><button type="button" className="kob-link" onClick={onSkip}>Skip</button></header>
      <div ref={car} className="kob-car" tabIndex={0} aria-roledescription="carousel" aria-label="What Kinora does"
        onScroll={(e) => { const el = e.currentTarget; const k = Math.round(el.scrollLeft / (el.clientWidth || 1)); if (k !== card) { setCard(k); haptic(3); } }}
        onKeyDown={(e) => { if (e.key === "ArrowRight") { e.preventDefault(); scrollTo(card + 1); } if (e.key === "ArrowLeft") { e.preventDefault(); scrollTo(card - 1); } }}>
        {SLIDES.map((s, k) => (
          <section key={s.h} className="kob-slide" role="group" aria-roledescription="slide" aria-label={`${k + 1} of ${SLIDES.length}: ${s.h}`}>
            <div className="kob-float">{k === 0 ? <SlideShoot /> : k === 1 ? <SlideDevelop /> : k === 2 ? <SlideExport /> : <SlideLookLab />}</div>
            <h2 className="dk-serif kob-h2">{s.h}</h2>
            <p className="kob-p">{s.p}</p>
          </section>
        ))}
      </div>
      <div className="kob-car-bottom">
        <div className="kob-dots" role="group" aria-label="Slides">
          {SLIDES.map((_, k) => <button key={k} type="button" className="kob-dot" aria-label={`Slide ${k + 1}`} aria-current={k === card} onClick={() => scrollTo(k)} />)}
        </div>
        <button type="button" className="kob-btn is-white" onClick={() => (card < SLIDES.length - 1 ? scrollTo(card + 1) : onDone())} data-testid="ob-continue">Continue</button>
      </div>
    </div>
  );
}

function Render({ sample, look, className, edge = 360 }: { sample: SampleKey; look: string; className?: string; edge?: number }) {
  const px = useSample(SAMPLES[sample].src, edge);
  const url = useRender(px, look);
  return url ? <img className={className} src={url} alt="" /> : <i className={`${className ?? ""} kob-dev`} aria-hidden="true" />;
}

function SlideShoot() {
  return <>
    <div className="kob-fc is-a dk-glass-hi"><div className="kob-vf"><Render sample="tallinn" look="film-500t" /><span className="kob-vf-lines" /></div><div className="kob-fc-row"><span className="dk-lcd"><i>FR</i><b>07</b><i>/24</i></span><span className="dk-lcd"><i>ISO</i><b>500</b></span></div></div>
    <div className="kob-fc is-b dk-glass-hi"><span className="dk-code">N-500T</span><b>Night Cine</b></div>
    <div className="kob-fc is-c"><span className="kob-shutter"><Camera aria-hidden /></span></div>
  </>;
}
function SlideDevelop() {
  return <>
    <div className="kob-fc is-a dk-glass-hi"><div className="kob-split"><img src={SAMPLES.cellar.src} alt="" /><Render sample="cellar" look="film-p400" /></div><div className="kob-fc-row"><span className="dk-code">Original</span><span className="dk-code">P-400 Portrait</span></div></div>
    <div className="kob-fc is-b dk-glass-hi kob-chipstack"><span className="dk-code">N-500T Night Cine</span><span className="dk-code">G-200 Golden</span><span className="dk-code">M-400 Grit</span></div>
    <div className="kob-fc is-c dk-glass-hi"><Render sample="dunes" look="kinora-k1" className="kob-fc-thumb" /><span className="kob-fc-k">K-1 Kinora Print</span></div>
  </>;
}
function SlideExport() {
  return <>
    <div className="kob-fc is-a dk-glass-hi"><Render sample="drone" look="film-e500" className="kob-fc-wide" /><div className="kob-fc-row"><span className="dk-lcd"><b>READY</b><i>CAPCUT</i></span><span className="dk-lcd"><b>971</b><i>KB</i></span></div></div>
    <div className="kob-fc is-b kob-fc-lcd"><span className="dk-lcd"><b>.CUBE</b><i>33³</i></span><span className="dk-lcd"><b>RESOLVE</b><i>65³</i></span></div>
    <div className="kob-fc is-c dk-glass-hi"><span className="dk-code">APPLE LOG</span><span className="dk-code">D-LOG M</span></div>
  </>;
}
function SlideLookLab() {
  return <>
    <div className="kob-fc is-a dk-glass-hi"><Render sample="canal" look="film-v50" className="kob-fc-wide" /><div className="kob-fc-row"><span className="dk-code">Reference</span><span className="dk-lcd"><b>LOOK LAB</b></span></div></div>
    <div className="kob-fc is-b dk-glass-hi"><b>Your look</b><span className="kob-fc-k">from one still</span></div>
    <div className="kob-fc is-c dk-glass-hi"><Render sample="lamp" look="film-v50" className="kob-fc-thumb" /><span className="kob-fc-k">On your photo</span></div>
  </>;
}

function VibeTile({ sample, look, on, onClick }: { sample: SampleKey; look: string; on: boolean; onClick: () => void }) {
  const name = nameOf(look);
  return (
    <button type="button" className="kob-vt" aria-pressed={on} aria-label={`${SAMPLES[sample].alt}, ${name}`} onClick={onClick} data-testid={`vibe-${look}`}>
      <Render sample={sample} look={look} edge={300} />
      <span className="dk-code">{lookCode(name)}</span>
      <span className="kob-vt-check" aria-hidden="true">{on && <Check />}</span>
    </button>
  );
}

function ShelfForVibe({ open, onOpenChange, onPick }: { open: boolean; onOpenChange: (v: boolean) => void; onPick: (id: string) => void }) {
  const px = useSample(SAMPLES.tallinn.src, 240);
  return <FilmShelf open={open} onOpenChange={onOpenChange} current="" currentId="" thumbSrc={px} base={{}} onLoad={onPick} />;
}

/** Step 2: your top look on a sample, or on your own photo (added to your Library, nothing uploaded). */
function TryOnPhoto({ top, onNext }: { top: string[]; onNext: () => void }) {
  const [look, setLook] = useState(top[0]);
  const [sample, setSample] = useState<SampleKey>("tallinn");
  const [own, setOwn] = useState<{ px: SourcePixels; url: string; name: string } | null>(null);
  const [hold, setHold] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const samplePx = useSample(own ? null : SAMPLES[sample].src, 720);
  const src = own?.px ?? samplePx;
  const url = useRender(src, look);
  useEffect(() => () => { if (own) URL.revokeObjectURL(own.url); }, [own]);

  const pickOwn = async (f: File | undefined) => {
    if (!f) return;
    try {
      const px = await decodeTo(f, { edge: 720 });
      setOwn({ px, url: URL.createObjectURL(f), name: f.name });
      // Into the Library with this look, so it's waiting in Develop
      const id = `${Date.now()}-0-${Math.random().toString(36).slice(2, 7)}`;
      await gallery.put({ id, name: f.name.replace(/\.[^.]+$/, "") || "Photo", created: Date.now(), blob: f, params: { ...DEFAULT_PARAMS, look, unbake: /image\/(jpe?g|heic|heif)/.test(f.type) ? 0.5 : 0 } });
      setMsg("Added to your Library. It stays on this device.");
    } catch { setMsg("That photo couldn't be opened here. Try a JPEG or PNG; RAW files open in Develop."); }
  };

  return <>
    <h2 className="dk-serif kob-h2">Try it on a photo</h2>
    <p className="kob-p">Your top look, developed by the engine. Hold the photo to see the original.</p>
    <div className="kob-try" onPointerDown={() => setHold(true)} onPointerUp={() => setHold(false)} onPointerLeave={() => setHold(false)} onPointerCancel={() => setHold(false)} data-testid="ob-try">
      <img className="kob-try-raw" src={own?.url ?? SAMPLES[sample].src} alt="" draggable={false} />
      {url && !hold ? <img className="kob-try-g" src={url} alt={`${own ? "Your photo" : SAMPLES[sample].alt}, ${nameOf(look)}`} draggable={false} /> : !url ? <i className="kob-try-g kob-dev" aria-hidden="true" /> : null}
      <span className="dk-code kob-try-tag">{hold ? "Original" : nameOf(look)}</span>
      <span className="kob-hold dk-glass" aria-hidden="true"><Eye /> Hold to compare</span>
    </div>
    <div className="kob-chiprow" role="radiogroup" aria-label="Your looks">
      {top.map((id) => <button key={id} type="button" role="radio" aria-checked={id === look} className="dk-chip" onClick={() => setLook(id)}>{nameOf(id)}</button>)}
    </div>
    <div className="kob-samples">
      {(["tallinn", "closeup", "dunes", "trio"] as SampleKey[]).map((k) => (
        <button key={k} type="button" className="kob-sample" aria-pressed={!own && sample === k} aria-label={`Sample: ${SAMPLES[k].alt}`} onClick={() => { setOwn(null); setSample(k); }}>
          <img src={SAMPLES[k].src} alt="" />
        </button>
      ))}
      <label className="kob-sample is-own" aria-label="Use my own photo">
        <Upload aria-hidden /><span>Your photo</span>
        <input type="file" accept="image/*" className="sr-only" onChange={(e) => { void pickOwn(e.target.files?.[0]); e.target.value = ""; }} data-testid="ob-own" />
      </label>
    </div>
    {msg && <p className="dk-fine" role="status">{msg}</p>}
    <button type="button" className="kob-btn is-dark kob-next" onClick={onNext} data-testid="ob-next">Continue</button>
  </>;
}

function Chips({ label, options, labels, value, onChange, multi }: { label: string; options: string[]; labels?: Record<string, string>; value: string[]; onChange: (v: string[]) => void; multi?: boolean }) {
  return (
    <div className="kob-field-g">
      <span className="dk-flabel kob-flabel">{label}</span>
      <div className="kob-chiprow" role={multi ? "group" : "radiogroup"} aria-label={label}>
        {options.map((o) => {
          const on = value.includes(o);
          return (
            <button key={o} type="button" className="dk-chip kob-chip" role={multi ? undefined : "radio"} aria-pressed={multi ? on : undefined} aria-checked={multi ? undefined : on}
              onClick={() => { onChange(multi ? (on ? value.filter((x) => x !== o) : [...value, o]) : [o]); haptic(4); }}>
              {on && multi && <Check aria-hidden />}{labels?.[o] ?? o}
            </button>
          );
        })}
      </div>
    </div>
  );
}

type PrimerId = "photos" | "camera";
const PRIMERS: { id: PrimerId; icon: typeof Images; title: string; body: string; allow: string; ask: () => Promise<boolean> }[] = [
  {
    id: "photos", icon: Images, title: "Your photos",
    body: "Kinora opens only the photos you pick, to develop them on this device. It never uploads your library.",
    allow: isNativeApp() ? "Allow" : "Got it",
    ask: async () => true, // the photo picker asks the system each time; nothing to request ahead
  },
  {
    id: "camera", icon: Camera, title: "Camera",
    body: "Shoot straight onto a roll with a look live in the viewfinder. Kinora only uses the camera while Shoot is open.",
    allow: "Allow",
    ask: async () => {
      if (!navigator.mediaDevices?.getUserMedia) return false;
      try { const s = await navigator.mediaDevices.getUserMedia({ video: true }); s.getTracks().forEach((t) => t.stop()); return true; } catch { return false; }
    },
  },
];

function Primers({ index, perms, onAnswer, onSkip }: { index: number; perms: FirstRun["perms"]; onAnswer: (id: PrimerId, v: "on" | "off") => void; onSkip: () => void }) {
  const i = Math.min(index, PRIMERS.length - 1), p = PRIMERS[i];
  const [asking, setAsking] = useState(false);
  return (
    <div className="kob is-dark" data-testid="ob-primers">
      <div className="kob-field is-safelight" aria-hidden="true" />
      <div className="kob-scroll">
        <header className="kob-hrow"><span className="dk-eyebrow-c">Before we ask · {i + 1} of {PRIMERS.length}</span><span /><button type="button" className="kob-link" onClick={onSkip}>Skip all</button></header>
        <div className="kob-primers">
          {PRIMERS.map((q, k) => {
            const Icon = q.icon;
            return (
              <div key={q.id} className={`kob-primer dk-glass-hi${k < i ? " is-gone" : ""}`} style={{ "--k": k - i } as React.CSSProperties} aria-hidden={k !== i}>
                <span className="kob-primer-ic"><Icon /></span>
                <h2 className="dk-serif">{q.title}</h2>
                <p>{q.body}</p>
                {perms[q.id] && <span className="dk-code">{perms[q.id] === "on" ? "Allowed" : "Not now"}</span>}
              </div>
            );
          })}
        </div>
        <p className="kob-p">{p.id === "photos" && !isNativeApp() ? "There's no system prompt for this one on the web: you choose each photo." : "This is a soft ask. The system prompt only appears if you tap Allow."}</p>
        <div className="kob-row2">
          <button type="button" className="kob-btn is-glass" onClick={() => onAnswer(p.id, "off")} disabled={asking}>Not now</button>
          <button type="button" className="kob-btn is-white" disabled={asking} data-testid="ob-allow"
            onClick={async () => { setAsking(true); const ok = await p.ask(); setAsking(false); onAnswer(p.id, ok ? "on" : "off"); }}>
            {asking ? "Asking…" : p.allow}
          </button>
        </div>
      </div>
    </div>
  );
}

