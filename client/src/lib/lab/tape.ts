/**
 * Analogue video tape, as the renderer draws it.
 *
 * What makes tape look like tape is the signal, not the colour. Brightness holds
 * about 240 lines across the picture and colour about 40, so colour smears far
 * past the edges it belongs to and arrives late (to the right). The player
 * sharpens what's left, which leaves halos. Every line starts at a slightly
 * different moment, so verticals shimmer, bend at the top and tear at the very
 * bottom where the heads switch. Worn oxide drops out as white streaks, and a
 * tracking error drifts through as a noisy band.
 *
 * The GLSL below runs in two places: `tapeSignal` replaces the source sample
 * before the look, `tapePlayback` adds noise, dropouts, text and scan lines
 * after it. Widths are fractions of the frame, so preview and export match.
 */

/** Lines down the picture: 480 for a landscape frame, more for a tall one so they stay fine. */
export const tapeLines = (w: number, h: number) => Math.round(480 * Math.min(1.5, Math.max(1, Math.sqrt(h / Math.max(1, w)) * 1.05)));

/** The furthest sideways the tape stage reads, as a fraction of the frame's width (tiled export needs the margin). */
export const TAPE_REACH = 0.2;

export type TapeText = "none" | "play" | "date";

export const TAPE_UNIFORMS = ["uTape", "uTapeN", "uTapeW", "uTapeText", "uTapeTex"];
export const TAPE_GLSL = `
uniform float uTape, uTapeN, uTapeW, uTapeText; // amount, lines, frame width (source UV), on-screen text on/off
uniform sampler2D uTapeTex;

float tapeFrame() { return mod(uSeed, 97.0); }
// One line's own noise, smooth along the line and unrelated to its neighbours
float tapeLine(float x, float l) { float i = floor(x); return mix(hash(vec2(i, l)), hash(vec2(i + 1.0, l)), smoothstep(0.0, 1.0, fract(x))) - 0.5; }
float tapeBand(float y) { float d = (y - fract(0.79 + uSeed * 0.0043)) / 0.011; return exp(-d * d); }
float tapeHead(float y) { return smoothstep(0.978, 0.983, y); }
// How far this line has slipped sideways, in frame widths
float tapeShift(float y) {
  float l = floor(y * uTapeN), n = hash(vec2(l, tapeFrame() + 3.0));
  float s = 0.0012 * sin(y * 11.0 + uSeed * 0.23) + 0.0008 * sin(y * 39.0 - uSeed * 0.41);
  s += (n - 0.5) * 0.0019;
  s += 0.011 * exp(-y * 55.0) * (0.8 + 0.4 * sin(uSeed * 0.31));
  s += tapeBand(y) * 0.02 * (0.35 + n);
  float h = tapeHead(y);
  s += h * (0.02 + (y - 0.978) * 3.2 + 0.03 * (n - 0.5));
  return s * uTape;
}
float tapeY(vec3 c) { return dot(c, vec3(0.299, 0.587, 0.114)); }
// The recorded signal at uv, still in the source's gamma
vec3 tapeSignal(vec2 uv, float line) {
  float w = uTapeW * uTape;
  float yn = 0.0, wn = 0.0;
  for (int i = -3; i <= 3; i++) { float k = float(i), g = exp(-k * k / 4.5); yn += tapeY(sampleSrc(uv + vec2(k * 0.0015 * w, 0.0))) * g; wn += g; }
  yn /= wn;
  float yw = 0.25 * (tapeY(sampleSrc(uv - vec2(0.0042 * w, 0.0))) + tapeY(sampleSrc(uv + vec2(0.0042 * w, 0.0)))
    + tapeY(sampleSrc(uv - vec2(0.0075 * w, 0.0))) + tapeY(sampleSrc(uv + vec2(0.0075 * w, 0.0))));
  float y = yn + 0.75 * uTape * (yn - yw);
  // Colour: a wide run to the left, a line and a half late
  float jit = hash(vec2(line, 5.0)) - 0.5;
  vec2 cu = uv - vec2(0.009 * w, 1.5 / uTapeN * uCrop.w * uTape);
  vec3 acc = vec3(0.0); float ws = 0.0;
  for (int i = -6; i <= 6; i++) { float k = float(i) + jit, g = exp(-k * k / 14.0); acc += sampleSrc(cu + vec2(k * 0.005 * w, 0.0)) * g; ws += g; }
  acc /= ws;
  return clamp(y + (acc - tapeY(acc)) * (1.0 + 0.2 * uTape), 0.0, 1.0);
}
// What the player adds on the way out: text, noise, dropouts, the torn last lines, scan lines
vec3 tapePlayback(vec3 c, vec2 Q) {
  float l = floor(Q.y * uTapeN), fr = tapeFrame(), band = tapeBand(Q.y), head = tapeHead(Q.y);
  if (uTapeText > 0.5) {
    vec2 o = Q + vec2(tapeShift(Q.y) * 0.6, 0.0);
    vec4 a = texture(uTapeTex, o), b = texture(uTapeTex, o - vec2(0.0035, 0.0));
    c = mix(c, vec3(0.03), 0.8 * b.a * (1.0 - a.a));
    c = mix(c, a.rgb, a.a * 0.94);
  }
  float y = tapeY(c);
  float n = tapeLine(Q.x * 250.0, l + fr * 31.0) + 0.7 * tapeLine(Q.x * 80.0, l * 1.7 + fr * 17.0);
  float u = tapeLine(Q.x * 24.0, floor(l / 2.0) + fr * 13.0), v = tapeLine(Q.x * 19.0, floor(l / 2.0) + fr * 19.0 + 400.0);
  c += uTape * (0.085 * (1.0 + 2.5 * band) * n * (1.0 - 0.55 * y) + 0.05 * (1.0 - 0.4 * y) * vec3(1.4 * v, -0.34 * u - 0.71 * v, 1.77 * u));
  // Dropouts: a line loses its signal for a moment, then recovers
  float r = hash(vec2(l * 1.3, fr * 7.7));
  if (r > 1.0 - uTape * (0.0028 + 0.2 * band)) {
    float x0 = hash(vec2(l, fr + 41.0)) * 1.1 - 0.1, len = 0.015 + 0.09 * hash(vec2(l, fr + 71.0));
    c = mix(c, vec3(0.93, 0.95, 0.97), step(x0, Q.x) * exp(-(Q.x - x0) / len * 2.2) * 0.85);
  }
  c = mix(c, vec3(0.12 + 0.75 * (tapeLine(Q.x * 160.0, l * 3.0 + fr) + 0.35)), head * 0.6 * uTape);
  // Scan lines, only where the output can hold them
  float pitch = uImgPx.y * uFrameRect.w / uTapeN;
  c *= 1.0 - 0.17 * uTape * smoothstep(1.6, 2.6, pitch) * (0.5 + 0.5 * cos(6.28318 * Q.y * uTapeN));
  return clamp(c, 0.0, 1.0);
}
`;

// ---------------------------------------------------------------- on-screen text

/** A 5 x 7 character set in the manner of a video recorder's (our own drawing): each row is five bits. */
const GLYPHS: Record<string, number[]> = {
  A: [14, 17, 17, 31, 17, 17, 17], B: [30, 17, 17, 30, 17, 17, 30], C: [14, 17, 16, 16, 16, 17, 14], D: [30, 17, 17, 17, 17, 17, 30],
  E: [31, 16, 16, 30, 16, 16, 31], F: [31, 16, 16, 30, 16, 16, 16], G: [14, 17, 16, 23, 17, 17, 15], J: [7, 2, 2, 2, 2, 18, 12],
  L: [16, 16, 16, 16, 16, 16, 31], M: [17, 27, 21, 21, 17, 17, 17], N: [17, 25, 21, 19, 17, 17, 17], O: [14, 17, 17, 17, 17, 17, 14],
  P: [30, 17, 17, 30, 16, 16, 16], R: [30, 17, 17, 30, 20, 18, 17], S: [15, 16, 16, 14, 1, 1, 30], T: [31, 4, 4, 4, 4, 4, 4],
  U: [17, 17, 17, 17, 17, 17, 14], V: [17, 17, 17, 17, 17, 10, 4], Y: [17, 17, 10, 4, 4, 4, 4],
  "0": [14, 17, 19, 21, 25, 17, 14], "1": [4, 12, 4, 4, 4, 4, 14], "2": [14, 17, 1, 2, 4, 8, 31], "3": [31, 2, 4, 2, 1, 17, 14],
  "4": [2, 6, 10, 18, 31, 2, 2], "5": [31, 16, 30, 1, 1, 17, 14], "6": [6, 8, 16, 30, 17, 17, 14], "7": [31, 1, 2, 4, 8, 8, 8],
  "8": [14, 17, 17, 14, 17, 17, 14], "9": [14, 17, 17, 15, 1, 2, 12], ".": [0, 0, 0, 0, 0, 12, 12], ">": [16, 24, 28, 30, 28, 24, 16], " ": [0, 0, 0, 0, 0, 0, 0],
};
const MONTHS = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];

/** "DEC. 25 2026" from an ISO date (today if there is none). */
export function tapeDate(iso?: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso ?? "");
  const [y, mo, d] = m ? [+m[1], +m[2], +m[3]] : (() => { const t = new Date(); return [t.getFullYear(), t.getMonth() + 1, t.getDate()]; })();
  return `${MONTHS[Math.min(12, Math.max(1, mo)) - 1]}. ${String(d).padStart(2, " ")} ${y}`;
}

/** Can the character set write this line? */
export const tapeCanWrite = (s: string) => [...s].every(ch => ch in GLYPHS);

/** The on-screen text for a w x h picture, on a transparent canvas. `scale` enlarges it for thumbnails. */
export function drawTapeText(kind: TapeText, date: string, w: number, h: number, scale = 1): HTMLCanvasElement {
  const k = 1280 / Math.max(w, h), W = Math.max(2, Math.round(w * k)), H = Math.max(2, Math.round(h * k));
  const c = document.createElement("canvas"); c.width = W; c.height = H;
  const g = c.getContext("2d")!; g.fillStyle = "#F4F6F2";
  const px = Math.min(W, H) * 0.0056 * scale, py = px * 1.18; // a character's dot
  const line = (s: string, x: number, y: number) => {
    [...s].forEach((ch, i) => (GLYPHS[ch] ?? GLYPHS[" "]).forEach((row, r) => {
      for (let b = 0; b < 5; b++) if (row & (16 >> b)) g.fillRect(x + (i * 6 + b) * px, y + r * py, px + 0.4, py + 0.4);
    }));
  };
  const mx = W * 0.075, my = H * 0.06;
  if (kind === "play") { line("PLAY >", mx, my); line("SP", W - mx - 11 * px, my); }
  if (kind !== "none") line(tapeDate(date), mx, H - my - 7 * py);
  return c;
}
