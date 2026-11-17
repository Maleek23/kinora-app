import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation } from "wouter";
import { ArrowLeft, Check, Share2, X } from "lucide-react";
import { LOOKS, sectionOf } from "@/lib/lab/pipeline";
import { haptic, prefersReducedMotion } from "@/lib/motion";
import { cue } from "@/lib/sound";
import { lookCode, lookTitle } from "@/pages/lab/develop/film";
import { SAMPLES, useRender, useSample, type SampleKey } from "@/pages/onboarding/samples";

/**
 * Guess the stock (/play), a daily game (docs/design/prototype: Themes & play).
 * Five real renders a day, the same five for everyone (seeded by the date):
 * name the look from three, inside ten seconds. A score card with the five
 * frames and your streak, shareable as a 9:16 image made on the device.
 */

const ROUNDS = 5, SECONDS = 10;
const KEY = "kinora.guess.v1";
const POOL = LOOKS.filter((l) => ["Signature", "Cinema", "Photo", "Black & White", "Slide & Instant"].includes(sectionOf(l)));
const SCENES = Object.keys(SAMPLES) as SampleKey[];

const today = () => { const d = new Date(), p = (n: number) => String(n).padStart(2, "0"); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; };
function rng(seed: string) {
  let h = 1779033703 ^ seed.length;
  for (let i = 0; i < seed.length; i++) { h = Math.imul(h ^ seed.charCodeAt(i), 3432918353); h = (h << 13) | (h >>> 19); }
  return () => { h = Math.imul(h ^ (h >>> 16), 2246822507); h = Math.imul(h ^ (h >>> 13), 3266489909); h ^= h >>> 16; return (h >>> 0) / 4294967296; };
}
interface Round { scene: SampleKey; look: string; choices: string[] }
export function roundsFor(date: string): Round[] {
  const r = rng(`kinora-guess-${date}`);
  const pick = <T,>(a: T[]) => a[Math.floor(r() * a.length)];
  const used = new Set<string>(), out: Round[] = [];
  const scenes = [...SCENES].sort(() => r() - 0.5);
  while (out.length < ROUNDS && used.size < POOL.length) {
    const l = pick(POOL); if (used.has(l.id)) continue; used.add(l.id);
    // two decoys from other families, so it's a fair guess
    const decoys = POOL.filter((x) => x.id !== l.id && (x.family ?? sectionOf(x)) !== (l.family ?? sectionOf(l)));
    const a = pick(decoys); let b = pick(decoys); let guard = 0; while (b.id === a.id && guard++ < 20) b = pick(decoys);
    out.push({ scene: scenes[out.length % scenes.length], look: l.id, choices: [l.id, a.id, b.id].sort(() => r() - 0.5) });
  }
  return out;
}

interface Answer { picked: string | null; ok: boolean }
interface Saved { date: string; answers: Answer[]; renders: string[]; streak: number; last: string | null }
function load(): Saved {
  try { const s = JSON.parse(localStorage.getItem(KEY) || "null"); if (s) return s; } catch { /* ignore */ }
  return { date: "", answers: [], renders: [], streak: 0, last: null };
}
function save(s: Saved) { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* per visit */ } }
const yesterday = (d: string) => { const t = new Date(`${d}T12:00:00`); t.setDate(t.getDate() - 1); return t.toISOString().slice(0, 10); };
const name = (id: string) => { const l = LOOKS.find((x) => x.id === id); return l ? { code: lookCode(l.name), title: lookTitle(l.name) } : { code: "", title: id }; };

export default function GuessPage() {
  const [, navigate] = useLocation();
  const date = useMemo(today, []);
  const rounds = useMemo(() => roundsFor(date), [date]);
  const [st, setSt] = useState<Saved>(() => { const s = load(); return s.date === date ? s : { ...s, date, answers: [], renders: [] }; });
  useEffect(() => save(st), [st]);
  useEffect(() => { document.title = "Guess the stock · Kinora"; document.body.dataset.focusTool = "1"; return () => { delete document.body.dataset.focusTool; }; }, []);

  const i = st.answers.length, over = i >= rounds.length;
  const back = () => (history.length > 1 ? history.back() : navigate("/"));

  return (
    <div className="gs" data-testid="guess-page">
      <div className="gs-scroll">
        <header className="lk-hrow">
          <button type="button" className="dk-ibtn dk-glass" onClick={back} aria-label="Back"><ArrowLeft aria-hidden /></button>
          <span className="dk-eyebrow-c">Guess the stock</span>
          <span className="gs-round" aria-label={`Round ${Math.min(i + 1, ROUNDS)} of ${ROUNDS}`}>{String(Math.min(i + 1, ROUNDS)).padStart(2, "0")}/{String(ROUNDS).padStart(2, "0")}</span>
        </header>
        {over
          ? <ScoreCard st={st} rounds={rounds} date={date} />
          : <Play key={i} round={rounds[i]} n={i} onAnswer={(a, render) => setSt((s) => {
              const answers = [...s.answers, a], renders = [...s.renders, render];
              const finished = answers.length >= ROUNDS;
              const streak = finished ? (s.last === yesterday(date) ? s.streak + 1 : s.last === date ? s.streak : 1) : s.streak;
              return { ...s, answers, renders, streak, last: finished ? date : s.last };
            })} />}
      </div>
    </div>
  );
}

function Play({ round, n, onAnswer }: { round: Round; n: number; onAnswer: (a: Answer, render: string) => void }) {
  const px = useSample(SAMPLES[round.scene].src, 480);
  const url = useRender(px, round.look);
  const [left, setLeft] = useState(SECONDS * 1000);
  const [picked, setPicked] = useState<string | null | undefined>(undefined);
  const started = useRef<number | null>(null);

  // the clock starts once the frame is on screen
  useEffect(() => {
    if (!url || picked !== undefined) return;
    started.current ??= performance.now();
    let raf = 0;
    const tick = () => {
      const l = Math.max(0, SECONDS * 1000 - (performance.now() - started.current!));
      setLeft(l);
      if (l <= 0) { answer(null); return; }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [url, picked]); // eslint-disable-line react-hooks/exhaustive-deps

  const answer = (id: string | null) => {
    if (picked !== undefined) return;
    setPicked(id);
    const ok = id === round.look;
    if (ok) { haptic("success"); cue("detentStrong"); } else haptic("warning");
    setTimeout(() => onAnswer({ picked: id, ok }, url ?? ""), prefersReducedMotion() ? 900 : 1500);
  };

  const frac = left / (SECONDS * 1000), C = 2 * Math.PI * 22;
  return (
    <div className="gs-play">
      <div className="gs-frame">
        {url ? <img src={url} alt={`Round ${n + 1}: ${SAMPLES[round.scene].alt}, in one of three looks`} /> : <span className="gs-dev" aria-label="Developing the frame" />}
        <span className="gs-timer" aria-hidden="true">
          <svg viewBox="0 0 52 52"><circle cx="26" cy="26" r="22" className="gs-ring-bg" /><circle cx="26" cy="26" r="22" className="gs-ring" style={{ strokeDasharray: C, strokeDashoffset: C * (1 - frac) }} /></svg>
          <b>{Math.ceil(left / 1000)}</b>
        </span>
      </div>
      <p className="gs-q dk-serif">Which look is this?</p>
      <div className="gs-choices" role="group" aria-label="Choices">
        {round.choices.map((id) => {
          const nm = name(id), state = picked === undefined ? "" : id === round.look ? " is-right" : id === picked ? " is-wrong" : " is-dim";
          return (
            <button key={id} type="button" className={`gs-choice dk-glass${state}`} onClick={() => answer(id)} disabled={picked !== undefined || !url} data-testid="guess-choice">
              <span className="dk-code">{nm.code}</span><b>{nm.title}</b>
              {picked !== undefined && id === round.look && <Check aria-label="Right answer" />}
              {picked !== undefined && id === picked && id !== round.look && <X aria-label="Your answer" />}
            </button>
          );
        })}
      </div>
      <p className="gs-live" role="status" aria-live="polite">
        {picked === undefined ? `${Math.ceil(left / 1000)} seconds` : picked === round.look ? "Right." : picked === null ? `Time. It was ${name(round.look).title}.` : `Not quite. It was ${name(round.look).title}.`}
      </p>
    </div>
  );
}

function ScoreCard({ st, rounds, date }: { st: Saved; rounds: Round[]; date: string }) {
  const score = st.answers.filter((a) => a.ok).length;
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  const share = async () => {
    setBusy(true); setNote(null);
    try {
      const blob = await shareCard(st, rounds, date, score);
      const file = new File([blob], `kinora-guess-${date}.png`, { type: "image/png" });
      const nav = navigator as Navigator & { canShare?: (d: { files: File[] }) => boolean };
      if (nav.canShare?.({ files: [file] })) { await navigator.share({ files: [file], title: "Guess the stock" }); }
      else { const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = file.name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000); setNote("Saved the card as an image."); }
      haptic("success");
    } catch { /* cancelled */ }
    setBusy(false);
  };

  return (
    <div className="gs-score">
      <p className="dk-eyebrow-c">Today · {new Date(`${date}T12:00:00`).toLocaleDateString(undefined, { day: "numeric", month: "short" })}</p>
      <h1 className="dk-serif gs-h">{score}/{ROUNDS} {score === 5 ? "Perfect eye" : score >= 3 ? "Good eye" : "Keep looking"}</h1>
      <div className="gs-minis">
        {rounds.map((r, k) => {
          const a = st.answers[k];
          return (
            <span key={k} className={`gs-mini${a?.ok ? " is-ok" : " is-no"}`}>
              {st.renders[k] && <img src={st.renders[k]} alt="" />}
              <i aria-label={a?.ok ? "Right" : "Wrong"}>{a?.ok ? <Check aria-hidden /> : <X aria-hidden />}</i>
              <small>{name(r.look).code}</small>
            </span>
          );
        })}
      </div>
      <div className="gs-streak dk-glass"><span className="trl-lcd"><i>STREAK</i><b>{String(st.streak).padStart(2, "0")}</b></span><span>{st.streak === 1 ? "day" : "days"} in a row. A new five tomorrow.</span></div>
      <button type="button" className="lk-use gs-share" onClick={share} disabled={busy} data-testid="guess-share"><Share2 aria-hidden /><span>Share score card</span></button>
      {note && <p className="dk-fine" role="status">{note}</p>}
      <div className="gs-answers">
        {rounds.map((r, k) => (
          <Link key={k} href={`/look/${encodeURIComponent(`k:${r.look}`)}`} className="dk-row dk-glass">
            <span className="dk-code">{name(r.look).code}</span><span className="min-w-0"><b>{name(r.look).title}</b><small>Round {k + 1} · {st.answers[k]?.ok ? "you got it" : "see the look"}</small></span>
          </Link>
        ))}
      </div>
      <p className="dk-fine">Every frame is a real render from Kinora's film engine, made on this device.</p>
    </div>
  );
}

/** The 9:16 share card: five frames, marks, score and streak, drawn on a canvas here. */
export async function shareCard(st: Saved, rounds: Round[], date: string, score: number): Promise<Blob> {
  const W = 1080, H = 1920, c = document.createElement("canvas"); c.width = W; c.height = H;
  const g = c.getContext("2d")!;
  g.fillStyle = "#13100E"; g.fillRect(0, 0, W, H);
  const glow = g.createRadialGradient(W / 2, 260, 40, W / 2, 260, 900); glow.addColorStop(0, "rgba(255,154,60,.28)"); glow.addColorStop(1, "rgba(255,154,60,0)");
  g.fillStyle = glow; g.fillRect(0, 0, W, H);
  await document.fonts?.ready;
  g.fillStyle = "#FFB36B"; g.font = "700 40px 'Barlow Condensed', 'Arial Narrow', sans-serif"; g.textAlign = "center";
  g.fillText("KINORA · GUESS THE STOCK", W / 2, 150);
  g.fillStyle = "rgba(246,239,231,.7)"; g.font = "500 34px Inter, system-ui, sans-serif";
  g.fillText(new Date(`${date}T12:00:00`).toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" }), W / 2, 210);
  g.fillStyle = "#F6EFE7"; g.font = "400 220px 'Instrument Serif', Georgia, serif"; g.fillText(`${score}/${ROUNDS}`, W / 2, 470);
  const imgs = await Promise.all(st.renders.map((u) => new Promise<HTMLImageElement | null>((res) => { if (!u) return res(null); const im = new Image(); im.onload = () => res(im); im.onerror = () => res(null); im.src = u; })));
  const fw = 300, fh = 300, gap = 30, x0 = (W - (fw * 3 + gap * 2)) / 2;
  imgs.forEach((im, k) => {
    const row = k < 3 ? 0 : 1, col = row === 0 ? k : k - 3, x = row === 0 ? x0 + col * (fw + gap) : x0 + (fw + gap) / 2 + col * (fw + gap), y = 600 + row * (fh + 90);
    g.save(); g.beginPath(); g.roundRect(x, y, fw, fh, 28); g.clip();
    if (im) { const s = Math.max(fw / im.width, fh / im.height); g.drawImage(im, x + (fw - im.width * s) / 2, y + (fh - im.height * s) / 2, im.width * s, im.height * s); } else { g.fillStyle = "#221D19"; g.fillRect(x, y, fw, fh); }
    g.restore();
    const ok = st.answers[k]?.ok;
    g.fillStyle = ok ? "#FF9A3C" : "#3A312A"; g.beginPath(); g.arc(x + fw - 36, y + 36, 26, 0, Math.PI * 2); g.fill();
    g.fillStyle = ok ? "#2B1504" : "#F6EFE7"; g.font = "700 30px Inter, system-ui, sans-serif"; g.fillText(ok ? "✓" : "✕", x + fw - 36, y + 47);
    g.fillStyle = "#FFB36B"; g.font = "700 34px 'Barlow Condensed', 'Arial Narrow', sans-serif"; g.fillText(name(rounds[k].look).code, x + fw / 2, y + fh + 52);
  });
  g.fillStyle = "#17110D"; g.beginPath(); g.roundRect(W / 2 - 260, 1430, 520, 110, 22); g.fill();
  g.fillStyle = "#FFB36B"; g.font = "700 54px 'Barlow Condensed', 'Arial Narrow', sans-serif"; g.fillText(`STREAK ${String(st.streak).padStart(2, "0")}`, W / 2, 1505);
  g.fillStyle = "rgba(246,239,231,.6)"; g.font = "500 30px Inter, system-ui, sans-serif"; g.fillText("Real renders from Kinora's film engine", W / 2, 1760);
  return new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error("canvas"))), "image/png"));
}
