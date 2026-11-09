/**
 * Shoot's sounds: a mechanical shutter click, the film-advance ratchet, the
 * rewind whirr and a dial detent. All of them are synthesised with WebAudio
 * from noise and tones at the moment they play, so there is nothing recorded
 * and nothing licensed.
 *
 * One setting (Off / Haptics only / Quiet / Normal), Quiet by default:
 * Japanese reviews of camera apps keep asking for shutters that can be turned
 * down. Sound is separate from reduced motion (that setting is about movement;
 * someone can want one without the other).
 *
 * Device mute: Safari 17+ is told the audio is "ambient", so the iPhone's
 * silent switch mutes it like other incidental app sounds. Elsewhere the
 * browser's own volume and mute apply; nothing plays while the page is hidden.
 */
import { haptic, type HapticKind } from "./motion";

export type SoundMode = "off" | "haptics" | "quiet" | "normal";
export const SOUND_MODES: SoundMode[] = ["off", "haptics", "quiet", "normal"];
export type Cue = "shutter" | "advance" | "rewind" | "detent" | "detentStrong";

const KEY = "kinora.sound";
const listeners = new Set<(m: SoundMode) => void>();
export const soundPrefs = {
  get(): SoundMode { try { const v = localStorage.getItem(KEY); return (SOUND_MODES as string[]).includes(v ?? "") ? v as SoundMode : "quiet"; } catch { return "quiet"; } },
  set(m: SoundMode) { try { localStorage.setItem(KEY, m); } catch { /* per visit */ } listeners.forEach(f => f(m)); },
  subscribe(f: (m: SoundMode) => void) { listeners.add(f); return () => { listeners.delete(f); }; },
};

/** Peak level for each mode. Quiet is about a quarter of Normal's loudness. */
const LEVEL: Record<SoundMode, number> = { off: 0, haptics: 0, quiet: 0.14, normal: 0.5 };
const HAPTIC: Record<Cue, HapticKind | number[]> = { shutter: "shutter", advance: "advance", rewind: [8, 45, 8, 45, 8, 45, 8, 45, 14], detent: "detent", detentStrong: "shutter" };

let ctx: AudioContext | null = null;
let noise: AudioBuffer | null = null;

function audio(): AudioContext | null {
  if (typeof window === "undefined") return null;
  try {
    // Safari 17+: incidental sound that the ringer switch mutes
    const nav = navigator as Navigator & { audioSession?: { type: string } };
    if (nav.audioSession && nav.audioSession.type !== "ambient") nav.audioSession.type = "ambient";
  } catch { /* not supported */ }
  try {
    ctx ??= new AudioContext({ latencyHint: "interactive" });
    if (ctx.state === "suspended") void ctx.resume();
    if (!noise) {
      noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
      const d = noise.getChannelData(0);
      let seed = 12345; // fixed seed: the same click every time
      for (let i = 0; i < d.length; i++) { seed = (seed * 1103515245 + 12345) & 0x7fffffff; d[i] = (seed / 0x3fffffff) - 1; }
    }
    return ctx;
  } catch { return null; }
}

/** A short burst of filtered noise: one mechanical tick. */
function tickAt(a: AudioContext, out: AudioNode, t: number, freq: number, dur: number, gain: number, q = 2.5) {
  const src = a.createBufferSource(); src.buffer = noise;
  const bp = a.createBiquadFilter(); bp.type = "bandpass"; bp.frequency.value = freq; bp.Q.value = q;
  const g = a.createGain();
  g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(gain, t + 0.0015); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  src.connect(bp).connect(g).connect(out);
  src.start(t, Math.random() * 0.5, dur + 0.02);
}
/** A short decaying tone: the body of the camera ringing. */
function toneAt(a: AudioContext, out: AudioNode, t: number, freq: number, dur: number, gain: number, type: OscillatorType = "sine") {
  const o = a.createOscillator(); o.type = type; o.frequency.setValueAtTime(freq, t); o.frequency.exponentialRampToValueAtTime(freq * 0.8, t + dur);
  const g = a.createGain();
  g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(gain, t + 0.002); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(out); o.start(t); o.stop(t + dur + 0.02);
}

const SYNTH: Record<Cue, (a: AudioContext, out: AudioNode, t: number) => void> = {
  // first curtain, a low thump of the mirror/body, second curtain, a faint spring
  shutter: (a, o, t) => {
    tickAt(a, o, t, 3400, 0.028, 0.9, 1.6);
    toneAt(a, o, t, 150, 0.05, 0.35);
    tickAt(a, o, t + 0.048, 2500, 0.034, 0.75, 1.8);
    toneAt(a, o, t + 0.05, 1900, 0.07, 0.05, "triangle");
  },
  // the lever's ratchet: quick teeth, slightly uneven, then the stop
  advance: (a, o, t) => {
    const teeth = [0, 0.024, 0.05, 0.073, 0.099, 0.124, 0.151];
    teeth.forEach((d, i) => tickAt(a, o, t + d, 4400 - i * 120, 0.012, 0.32, 4));
    tickAt(a, o, t + 0.19, 2100, 0.03, 0.5, 2);
    toneAt(a, o, t + 0.19, 230, 0.04, 0.12);
  },
  // the crank: a rattling whirr that speeds up as the film leaves the spool, then the leader lets go
  rewind: (a, o, t) => {
    const dur = 1.1;
    const src = a.createBufferSource(); src.buffer = noise; src.loop = true;
    const bp = a.createBiquadFilter(); bp.type = "bandpass"; bp.Q.value = 3;
    bp.frequency.setValueAtTime(900, t); bp.frequency.linearRampToValueAtTime(1500, t + dur);
    const g = a.createGain(); g.gain.value = 0;
    const env = a.createGain();
    env.gain.setValueAtTime(0, t); env.gain.linearRampToValueAtTime(0.5, t + 0.08); env.gain.setValueAtTime(0.5, t + dur - 0.15); env.gain.linearRampToValueAtTime(0, t + dur);
    // the rattle: a square LFO opening and closing the noise, faster as it goes
    const lfo = a.createOscillator(); lfo.type = "square";
    lfo.frequency.setValueAtTime(16, t); lfo.frequency.exponentialRampToValueAtTime(34, t + dur);
    const depth = a.createGain(); depth.gain.value = 0.5;
    lfo.connect(depth).connect(g.gain);
    const hum = a.createOscillator(); hum.type = "sawtooth";
    hum.frequency.setValueAtTime(95, t); hum.frequency.exponentialRampToValueAtTime(150, t + dur);
    const hg = a.createGain(); hg.gain.value = 0.05;
    src.connect(bp).connect(g).connect(env).connect(o);
    hum.connect(hg).connect(env);
    src.start(t); lfo.start(t); hum.start(t);
    src.stop(t + dur + 0.05); lfo.stop(t + dur + 0.05); hum.stop(t + dur + 0.05);
    tickAt(a, o, t + dur + 0.04, 1800, 0.05, 0.6, 1.5);
  },
  detent: (a, o, t) => tickAt(a, o, t, 2800, 0.012, 0.35, 3),
  detentStrong: (a, o, t) => { tickAt(a, o, t, 2200, 0.018, 0.55, 2.5); toneAt(a, o, t, 300, 0.03, 0.08); },
};

/** Play a cue as the setting says: sound and a haptic, only the haptic, or nothing. */
export function cue(kind: Cue, mode: SoundMode = soundPrefs.get()) {
  if (mode === "off") return;
  const h = HAPTIC[kind];
  if (typeof h === "string") haptic(h);
  else { try { navigator.vibrate?.(h); } catch { /* not supported */ } }
  if (mode === "haptics" || (typeof document !== "undefined" && document.hidden)) return;
  const a = audio(); if (!a || !noise) return;
  try {
    const master = a.createGain();
    // detents are the quietest: they happen many times a second while turning a dial
    master.gain.value = LEVEL[mode] * (kind.startsWith("detent") ? 0.5 : 1);
    master.connect(a.destination);
    SYNTH[kind](a, master, a.currentTime + 0.005);
    setTimeout(() => master.disconnect(), 2000);
  } catch { /* audio blocked until a tap */ }
}
