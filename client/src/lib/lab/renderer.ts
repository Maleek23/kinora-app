/**
 * WebGL2 renderer for Kinora: the film pass, stage by stage, in the order it
 * happens to real film.
 *
 *   capture   lateral chromatic aberration, gate weave, diffusion filter
 *             (Mist / Black Mist / Glimmer / Bloom), vignette (lens)
 *   exposure  bloom (veiling glare), halation (multi-bounce reflection off the
 *             base into the red layer), light leaks (stray light through a gap,
 *             diffused through the base), irradiation, MTF, acutance and DIR
 *             couplers (layer interaction): all as exposure in linear light,
 *             before the film's curves
 *   develop   grain from particles: binomial development of each layer's
 *             grains (Gaussian approximation) on the negative, as exposure
 *   look      negative + print: the baked 3D LUT (and its headroom LUT for
 *             leak exposure above source white)
 *   skin      protect / auto balance inside a skin mask read from the source
 *             before the look (see skin.ts)
 *   print     base fog, crystal grain, print grain, crossover, mottle
 *   display   device emulation
 *
 * Nothing is painted on: the look (the stock's curves and printer balance)
 * turns every added exposure into colour, so leaks and halos follow the photo's
 * own light and the stock. See docs/LAB.md, "Physical effects".
 *
 * Halation and bloom come from small blurred copies of the frame (separable
 * Gaussian passes at reduced resolution), so wide scatter stays cheap. Every
 * size is a fraction of the frame, so previews and full-resolution exports
 * match. The same pass renders photo and video exports and the camera view.
 */

import { TAPE_GLSL, TAPE_REACH, TAPE_UNIFORMS, drawTapeText, tapeLines } from "./tape";
import type { DeviceProfile } from "./pipeline";
import { GAUGE_SCALE, type Gauge, type TextureState } from "./texture";
import { MASK_GAIN, SKIN_GLSL, deepSkinRef, type SkinRender } from "./skincore";

const VERT = `#version 300 es
in vec2 aPos;
out vec2 vUv;
uniform vec4 uCrop; // x, y, w, h of the source in UV space
uniform vec4 uOut;  // the part of the output this draw covers (x, y down, w, h as fractions); (0, 0, 1, 1) for the whole frame
void main() {
  vec2 uv = aPos * 0.5 + 0.5;
  vUv = uCrop.xy + (uOut.xy + vec2(uv.x, 1.0 - uv.y) * uOut.zw) * uCrop.zw;
  gl_Position = vec4(aPos, 0.0, 1.0);
}`;

// Full-frame quad for offscreen passes (no crop, no flip)
const VERT_FS = `#version 300 es
in vec2 aPos;
out vec2 vUv;
void main() { vUv = aPos * 0.5 + 0.5; gl_Position = vec4(aPos, 0.0, 1.0); }`;

// Downsample passes: the same, over a region of the target (uOut: x, y, w, h as fractions), so they can be filled tile by tile
const VERT_FS_R = `#version 300 es
in vec2 aPos;
out vec2 vUv;
uniform vec4 uOut;
void main() { vUv = uOut.xy + (aPos * 0.5 + 0.5) * uOut.zw; gl_Position = vec4(aPos, 0.0, 1.0); }`;

const COMMON = `
float luma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
vec3 toLin(vec3 c) { return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(0.04045, c)); }
vec3 toSrgb(vec3 c) { c = max(c, 0.0); return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }
// A display-referred source stores lamps, sun and specular glints at (or near) white,
// though in the scene they were many times brighter. Scatter (halation, diffusion
// filters) is a fixed fraction of the light, so its source is the scene light, recovered
// with a smooth expansion: x1 below 0.5 linear, x8 at clip.
float sceneGain(vec3 lin) { float t = smoothstep(0.5, 1.0, max(lin.r, max(lin.g, lin.b))); return 1.0 + 7.0 * t * t; }
`;

/** Downsample the source into a scatter source: highlights for halation, the whole frame for bloom. */
const FRAG_SRC = `#version 300 es
precision highp float;
in vec2 vUv; out vec4 outColor;
uniform sampler2D uImage;
uniform vec4 uSrc;    // the part of the frame uImage holds (UV), (0, 0, 1, 1) unless filled in tiles
uniform vec2 uStep;   // source texel * downsample factor / 2
uniform float uMode;  // 0 = scene light (halation, diffusion filters), 1 = bloom (all light), 3 = smear (blown only)
${COMMON}
vec3 at(vec2 uv) { return texture(uImage, (uv - uSrc.xy) / uSrc.zw).rgb; }
void main() {
  vec3 a = at(vUv + vec2(-uStep.x, -uStep.y));
  vec3 b = at(vUv + vec2( uStep.x, -uStep.y));
  vec3 c = at(vUv + vec2(-uStep.x,  uStep.y));
  vec3 d = at(vUv + vec2( uStep.x,  uStep.y));
  vec3 lin = (toLin(a) + toLin(b) + toLin(c) + toLin(d)) * 0.25;
  float l = luma(lin);
  if (uMode < 0.5) {
    // All light scatters; the brightest scene light (recovered above white) dominates
    lin *= sceneGain(lin);
  } else if (uMode > 2.5) {
    // A digital sensor only streaks where it's fully blown
    lin = vec3(smoothstep(0.82, 0.99, l));
  }
  outColor = vec4(lin, 1.0);
}`;

/** One direction of a separable Gaussian blur. */
const FRAG_BLUR = `#version 300 es
precision highp float;
in vec2 vUv; out vec4 outColor;
uniform sampler2D uTex;
uniform vec2 uDir;    // texel step along the blur axis
uniform float uSigma; // in steps
void main() {
  vec3 acc = vec3(0.0); float ws = 0.0;
  for (int i = -12; i <= 12; i++) {
    float x = float(i);
    float w = exp(-0.5 * x * x / (uSigma * uSigma));
    acc += texture(uTex, vUv + uDir * x).rgb * w; ws += w;
  }
  outColor = vec4(acc / ws, 1.0);
}`;

/** Skin likelihood of the source (rendered neutral, before the look), downsampled; blurred afterwards into the mask. */
const FRAG_SKIN = `#version 300 es
precision highp float;
precision highp sampler3D;
in vec2 vUv; out vec4 outColor;
uniform sampler2D uImage;
uniform sampler3D uSrcLut;
uniform float uSrcLutSize, uSkinRange;
uniform vec2 uStep;
uniform vec4 uSrc;
${SKIN_GLSL}
void main() {
  float m = 0.0;
  for (int i = 0; i < 4; i++) {
    vec2 o = vec2(i == 0 || i == 2 ? -uStep.x : uStep.x, i < 2 ? -uStep.y : uStep.y);
    m += skinLik(skOklab(srcLut(texture(uImage, (vUv + o - uSrc.xy) / uSrc.zw).rgb)), uSkinRange);
  }
  outColor = vec4(vec3(m * 0.25), 1.0);
}`;

const FRAG = `#version 300 es
precision highp float;
precision highp sampler3D;
in vec2 vUv;
out vec4 outColor;
uniform sampler2D uImage;
uniform vec4 uSrc;        // the part of the full source uImage holds (UV x, y, w, h); (0, 0, 1, 1) unless rendering in tiles
uniform sampler2D uHalTex, uHalTexN, uHalTex3, uBloomTex, uNoiseTex, uDifBTex;
uniform sampler3D uLut, uHeadLut;
uniform float uLutSize, uHead, uHeadSize, uGrainNorm;
uniform vec2 uTexel;      // 1 / source size
uniform vec4 uCrop;       // visible part of the source, so frame-relative effects follow the output frame
uniform float uLongEdge;  // long edge of the visible source, in source pixels
uniform float uSeed;
uniform float uGrain, uGrainCell, uMono;
uniform float uHalation, uBloom, uIrr, uMtfR, uMtfMix, uAcut, uAber, uBleed, uFog, uLeak;
uniform vec2 uWeave, uLeakPos;
uniform float uLeakKind, uLeakEdge, uLeakSize, uLeakAlong, uLeakT, uSprocket, uSprocketPitch;
uniform vec2 uLeakSeed;
uniform vec3 uLeakF, uHalW, uHalA;
uniform vec2 uDifW;
uniform float uDifP, uDifMode, uDir, uDirR;
uniform float uGrainK, uGrainPx, uGrainArea, uDmax;
uniform vec4 uNoiseOff;
uniform float uGrainType, uClump, uPrintGrain, uPrintCell, uCross, uMottle, uMottleSeed, uMottleCell, uFlick, uEdge;
uniform vec3 uZone, uCrossDir, uHalTint;
uniform float uVignette;
uniform sampler2D uMistTex, uGlowTex, uSmearTex;
uniform float uCornerSoft, uDist, uFalloff, uFlare, uMist, uGlow, uSmear, uNoise, uFlash;
uniform float uFrame, uFrameR; uniform vec4 uFrameRect, uFrameSrc; uniform vec2 uImgPx;
uniform vec4 uOrient; // straighten angle (rad), zoom that hides the corners, flip x, flip y (±1)
uniform float uStamp, uStampN, uStampH; uniform float uStampD[9]; uniform vec2 uStampAt;
uniform float uSplit, uSplitTan, uBefore; // before/after: x < split shows the untouched source (split < 0: off); uBefore crossfades the whole frame to it
uniform float uDevGamma, uDevBlack, uDevWhite, uDevSat;
uniform vec3 uDevWb;
uniform sampler3D uSrcLut; uniform sampler2D uSkinTex;
uniform float uSrcLutSize, uSkin, uSkinProtect, uSkinBal, uSkinRange, uSkinShow, uSkinDeep, uSkinDeepRef;
${COMMON}
${SKIN_GLSL}

vec3 lut(vec3 c) {
  vec3 coord = clamp(c, 0.0, 1.0) * ((uLutSize - 1.0) / uLutSize) + 0.5 / uLutSize;
  return texture(uLut, coord).rgb;
}
// Headroom LUT: log2 shaper over source-linear 2^-10 .. 2^8 (see bakeHeadLut)
vec3 lutHead(vec3 lin) {
  vec3 x = clamp((log2(max(lin, 1e-6)) + 10.0) / 18.0, 0.0, 1.0);
  return texture(uHeadLut, x * ((uHeadSize - 1.0) / uHeadSize) + 0.5 / uHeadSize).rgb;
}
float hash(vec2 p) { p = fract(p * vec2(443.897, 441.423)); p += dot(p, p.yx + 19.19); return fract((p.x + p.y) * p.x); }
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
float fbm(vec2 p) {
  float a = 0.5, n = 0.0;
  for (int i = 0; i < 4; i++) { n += a * vnoise(p); p = p * 2.03 + 17.1; a *= 0.5; }
  return n / 0.9375;
}

// Light leak as exposure. Stray light reaches the film through a gap and spreads
// through the base before it reaches the emulsion, so the leak is an exposure
// field added to every layer before development; the stock's own curves and
// printer balance turn it into colour. Returned in source-linear units (1.0 =
// source white) per unit of uLeak exposure; the caller weights it per layer.
//   kind 0 back-door gap: a broad wash from outside the frame
//   kind 1 edge gap: light along a whole edge (end-of-roll burn)
//   kind 2 canister lip: a narrow slot of light at one point on an edge
// Diffusion through the base: Gaussian core (erfc of the depth for a line source)
// plus an exponential tail. The front is ragged: fractal noise, seeded per roll,
// warps the depth and modulates the exposure log-normally.
float erfcA(float x) { // Abramowitz-Stegun 7.1.26, x >= 0 mirrored
  float z = abs(x), t = 1.0 / (1.0 + 0.3275911 * z);
  float y = t * (0.254829592 + t * (-0.284496736 + t * (1.421413741 + t * (-1.453152027 + t * 1.061405429)))) * exp(-z * z);
  return x >= 0.0 ? y : 2.0 - y;
}
float leakField(vec2 Q, vec2 sz) {
  float sh = min(sz.x, sz.y);
  vec2 pp = Q * sz;
  float t = uLeakT; vec2 sd = uLeakSeed;
  if (uLeakKind < 0.5) {
    // Back-door gap: soft and wide, light already spread by the camera body
    float d = length((Q - uLeakPos) * vec2(1.0, 1.3));
    float n = fbm(Q * 2.3 + sd + t * 0.05);
    return (0.62 * exp(-d * d * 3.5) + 0.38 * exp(-d / 0.32)) * exp(0.9 * (n - 0.5));
  }
  float e = uLeakEdge;
  // u: along the edge, v: depth from the edge, both in short-edge units
  float v = e < 0.5 ? sz.y - pp.y : e < 1.5 ? pp.y : e < 2.5 ? pp.x : sz.x - pp.x;
  float u = e < 1.5 ? pp.x : pp.y;
  float len = e < 1.5 ? sz.x : sz.y;
  v /= sh; float un = u / len; u /= sh;
  // Diffusion length through the base
  float R = 0.05 + 0.25 * uLeakSize;
  // Ragged front: fine feathery streaks pointing into the frame, over a gentler wander
  float nf = fbm(vec2(u * 75.0 + t * 0.6, v * 36.0 - t * 0.4) + sd);
  float nm = fbm(vec2(u * 16.0 - t * 0.2, v * 5.0 + 11.3) + sd.yx);
  float nw = fbm(vec2(u * 2.0 + t * 0.15, 3.7) + sd * 0.37);
  float x = v - R * (0.42 * (nf - 0.5) * smoothstep(0.3, 0.9, v / R) + 0.22 * (nm - 0.5));
  float src, P;
  if (uLeakKind < 1.5) {
    // Edge gap: strongest around the chosen position, wandering along the edge
    src = (0.78 + 0.4 * exp(-pow((un - uLeakAlong) / 0.42, 2.0))) * (0.85 + 0.3 * nw);
    P = 0.75 * 0.5 * erfcA((x - 0.55 * R) / (0.4 * R)) + 0.25 * exp(-max(x, 0.0) / (0.22 * R));
  } else {
    // Canister lip: a slot of light at one point; spreads as a fan
    float du = (u - uLeakAlong * len / sh) / (0.1 + 0.25 * uLeakSize);
    float rr = length(vec2(du, x / (2.5 * R)));
    src = 1.6 * (0.85 + 0.3 * nw);
    P = 0.7 * 0.5 * erfcA((rr - 0.4) / 0.3) + 0.3 * exp(-rr / 0.2);
  }
  // Sprocket holes in the rebate shade the light piping through the base, leaving
  // periodic lobes that fade with depth
  if (uSprocket > 0.0) {
    float ph = fract(u * sh / max(uSprocketPitch, 1.0));
    float hole = smoothstep(0.18, 0.3, ph) * (1.0 - smoothstep(0.62, 0.74, ph));
    src *= 1.0 - uSprocket * 0.8 * hole * exp(-v / max(0.35 * uSprocketPitch / sh, 1e-3));
  }
  return src * P * exp(1.1 * (nf - 0.5) * smoothstep(0.0, 1.0, x / R));
}

// Zero-mean, roughly unit-variance grain field at a given particle size (in source pixels)
float grainField(vec2 px, float cell, float salt) {
  vec2 p = px / cell + vec2(uSeed * 0.731 + salt * 17.3, uSeed * 0.417 - salt * 9.1);
  float n = (vnoise(p) - 0.5) + 0.55 * (vnoise(p * 2.07 + 31.7) - 0.5) + 0.3 * (vnoise(p * 4.3 - 11.3) - 0.5);
  return n * 4.2;
}

// Crystal grain: each developed crystal leaves a soft dye cloud. Clouds per cell
// are Poisson-distributed with a rate proportional to the layer's density, and
// the density is multiplied by (cloud field / its expected value): mean-preserving,
// with fluctuations growing as sqrt(density), and visibly made of particles.
float crystal(vec2 px, float D, float r, float salt) {
  float cell = 2.2 * r;
  float lamBase = clamp(1.6 * (D + 0.12), 0.25, 6.5);
  vec2 c0 = floor(px / cell);
  float F = 0.0, E = 0.0;
  for (int dy = -1; dy <= 1; dy++) for (int dx = -1; dx <= 1; dx++) {
    vec2 cid = c0 + vec2(float(dx), float(dy));
    float lam = lamBase * max(0.05, 1.0 + uClump * 1.8 * (vnoise(cid * 0.21 + salt * 5.0) - 0.5));
    float h = hash(cid + salt * 7.13 + uSeed * 0.013);
    float pk = exp(-lam), Fc = pk; int n = 0;
    for (int k = 1; k <= 10; k++) { if (h <= Fc) break; pk *= lam / float(k); Fc += pk; n = k; }
    for (int k = 0; k < 10; k++) {
      if (k >= n) break;
      float fk = float(k);
      vec2 pos = (cid + vec2(hash(cid + fk * 1.31 + salt), hash(cid + fk * 2.77 + salt * 1.9))) * cell;
      float rr = r * (0.7 + 0.6 * hash(cid + fk * 3.91 + salt * 2.3));
      vec2 d = px - pos;
      F += exp(-dot(d, d) / (2.0 * rr * rr));
    }
  }
  // Expected cloud field: rate per area x integral of one cloud (2*pi*r^2, mean radius^2 ~ 1.03 r^2)
  E = lamBase / (cell * cell) * 6.2832 * r * r * 1.03;
  return F / max(E, 1e-3);
}

// Lens: gentle barrel distortion around the frame centre. Corners stay put, the
// middle swells a little, so no black edges appear.
vec2 distortUv(vec2 uv) {
  if (uDist <= 0.0) return uv;
  vec2 c = uCrop.xy + uCrop.zw * 0.5;
  vec2 d = (uv - c) / uCrop.zw;
  float asp = uImgPx.x / max(uImgPx.y, 1.0);
  vec2 dn = d * vec2(asp, 1.0);
  float rc = dot(vec2(asp, 1.0) * 0.5, vec2(asp, 1.0) * 0.5);
  float k = uDist * 0.14;
  return c + d * uCrop.zw * (1.0 + k * dot(dn, dn) / rc) / (1.0 + k);
}

// Seven-segment LED digits for the date stamp (our own drawing). Cell: x 0..1, y 0..1 (down).
float segD(vec2 p, vec2 a, vec2 b) { vec2 pa = p - a, ba = b - a; float h = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0); return length(pa - ba * h); }
float sevenSeg(vec2 p, int d) {
  if (d == 10) return 1e3;
  if (d == 11) return segD(p, vec2(0.55, 0.02), vec2(0.45, 0.28));
  int m = d == 0 ? 63 : d == 1 ? 6 : d == 2 ? 91 : d == 3 ? 79 : d == 4 ? 102 : d == 5 ? 109 : d == 6 ? 125 : d == 7 ? 7 : d == 8 ? 127 : 111;
  float r = 1e3;
  if ((m & 1) != 0) r = min(r, segD(p, vec2(0.14, 0.05), vec2(0.86, 0.05)));
  if ((m & 2) != 0) r = min(r, segD(p, vec2(0.9, 0.09), vec2(0.9, 0.46)));
  if ((m & 4) != 0) r = min(r, segD(p, vec2(0.9, 0.54), vec2(0.9, 0.91)));
  if ((m & 8) != 0) r = min(r, segD(p, vec2(0.14, 0.95), vec2(0.86, 0.95)));
  if ((m & 16) != 0) r = min(r, segD(p, vec2(0.1, 0.54), vec2(0.1, 0.91)));
  if ((m & 32) != 0) r = min(r, segD(p, vec2(0.1, 0.09), vec2(0.1, 0.46)));
  if ((m & 64) != 0) r = min(r, segD(p, vec2(0.14, 0.5), vec2(0.86, 0.5)));
  return r;
}

// Full-source UV to uImage UV (a tile holds only part of the source)
vec4 srcTex(vec2 uv) { return texture(uImage, (uv - uSrc.xy) / uSrc.zw); }
vec3 sampleSrc(vec2 uv) {
  uv = distortUv(uv);
  // Lateral chromatic aberration: red slightly larger, blue slightly smaller toward the corners
  if (uAber > 0.0) {
    vec2 c = uCrop.xy + uCrop.zw * 0.5;
    vec2 d = uv - c;
    float k = uAber * 0.0025;
    return vec3(srcTex(c + d * (1.0 + k)).r, srcTex(uv).g, srcTex(c + d * (1.0 - k)).b);
  }
  return srcTex(uv).rgb;
}

${TAPE_GLSL}
// Straighten and flip about the crop centre, in output pixels so the angle is true on any aspect
vec2 orientUv(vec2 U) {
  if (uOrient.x != 0.0 || uOrient.z < 0.0 || uOrient.w < 0.0) {
    vec2 oc = uCrop.xy + uCrop.zw * 0.5;
    vec2 od = (U - oc) / uCrop.zw * uImgPx * uOrient.zw;
    float ocs = cos(uOrient.x), osn = sin(uOrient.x);
    od = vec2(ocs * od.x - osn * od.y, osn * od.x + ocs * od.y) / uOrient.y;
    U = oc + od / uImgPx * uCrop.zw;
  }
  return U;
}

void main() {
  // Frame: the picture sits inside a border, cropped to the border's window
  vec2 q = (vUv - uCrop.xy) / uCrop.zw;
  vec2 Q = q; bool inside = true;
  vec2 U = vUv;
  if (uFrame > 0.5) {
    Q = (q - uFrameRect.xy) / uFrameRect.zw;
    vec2 qpx = abs(Q - 0.5) * uFrameRect.zw * uImgPx;           // distance from the window centre, output pixels
    vec2 half_ = 0.5 * uFrameRect.zw * uImgPx - vec2(uFrameR);
    float dc = length(max(qpx - half_, 0.0)) - uFrameR;
    inside = dc <= 0.0;
    U = uCrop.xy + (uFrameSrc.xy + clamp(Q, 0.0, 1.0) * uFrameSrc.zw) * uCrop.zw;
  }
  vec2 still = U;
  float tapeL = 0.0;
  if (uTape > 0.0) {
    // Tape: the picture is a stack of lines, each slipped sideways a little
    tapeL = floor(Q.y * uTapeN);
    vec2 span = uCrop.zw * (uFrame > 0.5 ? uFrameSrc.zw : vec2(1.0));
    U += vec2(tapeShift(Q.y), (tapeL + 0.5) / uTapeN - Q.y) * span;
  }
  U = orientUv(U); still = orientUv(still);
  vec2 uv = U + uWeave;
  vec3 srcLin = toLin(uTape > 0.0 ? tapeSignal(uv, tapeL) : sampleSrc(uv));

  // Resolution: lens + emulsion MTF (and the user's softness), in linear light.
  // One ring of samples feeds MTF, irradiation (light spreading in the emulsion)
  // and acutance (the edge contrast development leaves at boundaries).
  if (uMtfMix > 0.0 || uIrr > 0.0 || uAcut > 0.0 || uEdge > 0.0) {
    vec3 ring = vec3(0.0); float ws = 0.0;
    for (int i = 0; i < 8; i++) {
      float a = float(i) * 0.7854 + 0.39;
      vec2 d = vec2(cos(a), sin(a)) * uTexel * uMtfR;
      ring += toLin(sampleSrc(uv + d)) * 0.13; ws += 0.13;
      ring += toLin(sampleSrc(uv + d * 2.0)) * 0.05; ws += 0.05;
    }
    vec3 blur = (ring + srcLin * 0.2) / (ws + 0.2);
    // Acutance: push each pixel away from its neighbourhood in density (log) space
    vec3 ratio = max(srcLin, 1e-4) / max(blur, 1e-4);
    if (uAcut > 0.0) srcLin *= pow(ratio, vec3(uAcut * 0.6));
    // Inter-layer effect: the layers develop edges differently, leaving faint colour at boundaries
    if (uEdge > 0.0) srcLin *= pow(vec3(luma(ratio)), uEdge * vec3(0.35, 0.0, -0.35));
    srcLin = mix(srcLin, blur, clamp(uMtfMix + uIrr * 0.55, 0.0, 1.0));
  }

  // DIR couplers (layer interaction): as a layer develops it releases inhibitor that
  // diffuses a short way and slows development in its own and the other layers.
  // On negative density (D ~ gamma log10 E) with a small lateral Gaussian:
  //   self:  D'_m = D_m + a (D_m - G*D_m)       edge contrast; 0 on uniform areas
  //   inter: D'_m += b (G*D_m - mean_k G*D_k)   inhibition matrix b (I - J/3): colour separation; 0 on neutrals
  // Both terms vanish on uniform grey patches, so grey ramps keep the stock's curves.
  if (uDir > 0.0) {
    vec3 acc = vec3(0.0);
    for (int i = 0; i < 8; i++) {
      float a = float(i) * 0.7854 + 0.2;
      vec2 o = vec2(cos(a), sin(a)) * uTexel * uDirR;
      acc += log(max(toLin(sampleSrc(uv + o)), 1e-4)) * 0.6 + log(max(toLin(sampleSrc(uv + o * 2.0)), 1e-4)) * 0.4;
    }
    vec3 Lc = acc / 8.0, L0 = log(max(srcLin, 1e-4));
    float m = (Lc.r + Lc.g + Lc.b) / 3.0;
    vec3 dL = 0.35 * uDir * (L0 - Lc) + 0.3 * uDir * (Lc - m);
    srcLin *= exp(dL);
  }

  // Video tape: colour carries far less resolution than brightness and trails sideways.
  // Average the colour along a horizontal run (mostly to the left, so it lags to the
  // right) and put it back under this pixel's own brightness.
  if (uBleed > 0.5) {
    vec3 acc = vec3(0.0); float wsum = 0.0;
    for (int i = -2; i <= 7; i++) {
      float w = 1.0 - abs(float(i) - 2.5) / 6.0;
      acc += toLin(sampleSrc(uv - vec2(float(i) * uBleed / 7.0 * uTexel.x, 0.0))) * w; wsum += w;
    }
    vec3 cb = acc / wsum;
    srcLin = cb * (luma(srcLin) / max(luma(cb), 1e-4));
  }

  // Lens character: radius from the centre, 1 at the corners
  float asp = uImgPx.x / max(uImgPx.y, 1.0);
  float rn = length((Q - 0.5) * vec2(asp, 1.0)) / length(vec2(asp, 1.0) * 0.5);
  // Corner softness: a cheap lens loses sharpness (and focus, with field curvature) toward the edges
  if (uCornerSoft > 0.0) {
    float rad = uCornerSoft * 0.0065 * uLongEdge * rn * rn;
    if (rad > 0.4) {
      vec3 acc = vec3(0.0);
      for (int i = 0; i < 8; i++) {
        float a = float(i) * 0.7854 + 0.2;
        vec2 o = vec2(cos(a), sin(a)) * uTexel * rad;
        acc += toLin(sampleSrc(uv + o)) + toLin(sampleSrc(uv + o * 0.5));
      }
      srcLin = mix(srcLin, acc / 16.0, clamp(rn * rn * 1.3, 0.0, 1.0) * min(1.0, uCornerSoft * 1.6));
    }
  }
  // Natural light falloff (cos^4 of the field angle)
  if (uFalloff > 0.0) { float ct = cos(atan(rn * 0.95)); srcLin *= mix(1.0, ct * ct * ct * ct, uFalloff); }
  // On-camera flash: a bright centre falling off into dark, with slightly cool light
  if (uFlash > 0.0) {
    srcLin *= mix(1.0, 1.55 * exp(-2.1 * rn * rn) + 0.12, uFlash);
    srcLin *= mix(vec3(1.0), vec3(0.94, 1.0, 1.08), uFlash);
  }
  // Veiling flare: scene light scattered inside the lens lifts the blacks
  if (uFlare > 0.0) {
    float veil = 0.6 * luma(texture(uBloomTex, vec2(0.5)).rgb) + 0.4 * luma(texture(uBloomTex, U).rgb);
    srcLin = srcLin * (1.0 - 0.04 * uFlare) + uFlare * 0.07 * veil * vec3(1.0, 0.98, 0.95);
  }
  // Diffusion filter in front of the lens: a fraction p of the light is deflected into
  // the filter's spread function K (core + halo + bloom), E' = (1 - p) E + p K*E, on
  // scene light (recovered above white). Mist veils the shadows; Black Mist's dark
  // particles absorb most of the veil so only light spilling into darker
  // surroundings shows; Glimmer is a tight sparkle; Bloom is broad. Neutral.
  if (uMist > 0.0) {
    float gn = sceneGain(srcLin);
    vec3 K = uDifW.x * texture(uMistTex, U).rgb + uDifW.y * texture(uDifBTex, U).rgb;
    vec3 dS = K - srcLin * gn;
    if (uDifMode > 0.5) dS = max(dS, 0.0) * 0.85;
    srcLin = max(srcLin + uDifP * dS / gn, 0.0);
  }
  if (uGlow > 0.0) {
    vec3 g = texture(uGlowTex, U).rgb;
    srcLin = mix(srcLin, max(srcLin, g * 1.1), uGlow * 0.45) + g * uGlow * 0.08;
  }
  // Digital sensor smear: blown highlights leak a vertical streak down the column
  if (uSmear > 0.0) srcLin += texture(uSmearTex, U).rgb * uSmear * 4.0;

  // Vignette: optical falloff toward the corners
  if (uVignette > 0.0) {
    vec2 qv = Q * 2.0 - 1.0;
    float rr = length(qv * vec2(1.0, 0.92)) / 1.3;
    srcLin *= 1.0 - uVignette * 0.85 * smoothstep(0.35, 1.0, rr);
  }

  // Scatter before the film forms the image: bloom (veiling glare) and
  // halation (red-orange, from light reflected off the base back into the red layer)
  if (uBloom > 0.0) srcLin = srcLin * (1.0 - 0.12 * uBloom) + texture(uBloomTex, U).rgb * 0.3 * uBloom;
  // Halation, before development: light passing the emulsion reflects off the back of the
  // base and re-exposes it, bounce after bounce, each wider (sigma sqrt k) and weaker (a_k):
  //   E' = E + h sum_k a_k w (G_{sigma sqrt k}*S - S)+     (S: scene light, w: layer weights)
  // The red-sensitive layer sits next to the base, so it takes most; the green some,
  // the blue (behind the yellow filter) almost none. Only light arriving from brighter
  // surroundings adds; uniform areas are untouched, so the stock's curves hold. The
  // colour comes from the film: weak red-layer exposure prints red-orange.
  if (uHalation > 0.0) {
    vec3 H = uHalA.x * texture(uHalTex, U).rgb + uHalA.y * texture(uHalTexN, U).rgb + uHalA.z * texture(uHalTex3, U).rgb;
    vec3 S = srcLin * sceneGain(srcLin);
    // Per channel: the light that reaches the base is the light the layers above let
    // through, so a red lamp halates strongly and a blue one hardly at all
    srcLin += uHalW * max(H - S, 0.0) * uHalation * 0.33 * uFlick;
  }

  // Light leak: stray-light exposure on every layer, before development
  if (uLeak > 0.0) {
    float L = leakField(Q, uImgPx * uFrameRect.zw);
    srcLin += uLeak * uFlick * L * uLeakF;
  }
  vec3 expLin = srcLin;

  // Grain, from particles, on the negative: each layer of a pixel holds n = A_pixel /
  // A_particle grains, each developed with probability p = D / Dmax, so the developed
  // count is binomial; a Gaussian with the same mean and variance gives
  //   sigma_D = Dmax sqrt(p (1 - p) / n)
  // Each dye cloud is soft (the noise texture is pre-blurred by one cloud), and the
  // fluctuation enters as exposure (dD / gamma) so the print curve shapes how much shows.
  if (uGrain > 0.0 && uGrainType < 0.5) {
    vec3 e = max(srcLin, 1e-5);
    // Generic negative: gamma 0.6, grey card at 0.95 above base, fog floor 0.1
    vec3 Dn = clamp(0.95 + 0.6 * log(e / 0.18) / 2.302585, 0.1, uDmax - 0.05);
    vec3 pr = Dn / uDmax;
    float l = luma(toSrgb(e));
    float zs = 1.0 - smoothstep(0.1, 0.4, l), zh = smoothstep(0.55, 0.88, l);
    float zone = zs * uZone.x + max(0.0, 1.0 - zs - zh) * uZone.y + zh * uZone.z;
    vec3 sig = uGrainK * uGrainNorm * uGrain * zone * uDmax * sqrt(pr * (1.0 - pr) / uGrainArea);
    vec2 gp = (vUv - uCrop.xy) / uTexel / uGrainPx;
    vec4 nA = texture(uNoiseTex, gp / 512.0 + uNoiseOff.xy) * 2.0 - 1.0;
    vec4 nB = texture(uNoiseTex, mat2(0.8, -0.6, 0.6, 0.8) * gp / (0.9 * 512.0) + uNoiseOff.zw) * 2.0 - 1.0;
    vec4 nC = texture(uNoiseTex, mat2(0.28, 0.96, -0.96, 0.28) * gp / (1.35 * 512.0) - uNoiseOff.yx) * 2.0 - 1.0;
    // Layers: red grains finest, blue largest; dye clouds of the three layers overlap,
    // so a shared part dominates (the print sees them through each other)
    vec3 z = uMono > 0.5 ? vec3(nA.a) : (0.9 * vec3(nA.a) + 0.38 * vec3(nB.r, nA.g, nC.b)) / 0.977;
    z *= 4.0; // texture holds z / 4
    vec3 dl = sig * z / 0.6;
    // Mean-preserving in exposure: E[10^x] = exp((ln10 sigma)^2 / 2)
    vec3 s2 = sig / 0.6 * 2.302585;
    srcLin = e * exp(dl * 2.302585 - 0.5 * s2 * s2);
  }

  vec3 c = lut(toSrgb(srcLin));
  // Exposure above source white (leaks): the film's own shoulder, from the headroom LUT
  if (uHead > 0.5) {
    float mx = max(srcLin.r, max(srcLin.g, srcLin.b));
    if (mx > 0.95) c = mix(c, lutHead(srcLin), smoothstep(0.95, 1.0, mx));
  }
  srcLin = expLin;

  // Skin: inside the mask (read from the source before the look), keep the look's
  // lightness (deep skin detail aside) and bring back part of the source skin colour; auto balance turns
  // what's left toward the skin line. Everything outside the mask is untouched.
  float skinM = 0.0;
  if (uSkin > 0.5) {
    vec3 st = skOklab(srcLut(toSrgb(srcLin)));
    float lik = skinLik(st, uSkinRange);
    skinM = clamp(texture(uSkinTex, U).r * ${MASK_GAIN.toFixed(2)}, 0.0, 1.0) * skSmooth(0.03, 0.3, lik);
    if (skinM > 0.0 && (uSkinProtect > 0.0 || uSkinBal != 0.0 || uSkinDeep > 0.0)) {
      vec3 lk = skOklab(c);
      float Cl = length(lk.yz), Cs = length(st.yz);
      vec2 tgt = Cs > 1e-5 ? st.yz * (min(Cs, 1.5 * Cl) / Cs) : vec2(0.0);
      // Deep skin detail: dark skin the look darkened more than light skin comes back toward the look's light-skin ratio
      vec3 o = skDeep(vec3(lk.x, mix(lk.yz, tgt, uSkinProtect * skinM)), st.x, uSkinDeep * skinM, uSkinDeepRef);
      float t = radians(uSkinBal * skinM), co = cos(t), si = sin(t);
      c = skFromOklab(vec3(o.x, o.y * co - o.z * si, o.y * si + o.z * co));
    }
  }

  // Print: base fog lifts the blacks with a warm cast
  vec3 cl = toLin(c);
  if (uFog > 0.0) cl += uFog * 0.03 * vec3(1.0, 0.82, 0.62) * (1.0 - cl);

  vec2 px = (vUv - uCrop.xy) / uTexel;
  // Ageing in the dye layers (density space): crossover tints shadows and
  // highlights in opposite directions; mottle is slow, uneven colour blotching
  if (uCross > 0.0 || uMottle > 0.0) {
    vec3 D = -log(max(cl, vec3(1e-4))) / log(10.0);
    float l = luma(cl);
    float ws = 1.0 - smoothstep(0.02, 0.35, l), wh = smoothstep(0.35, 0.9, l);
    D -= uCross * 0.16 * (ws - wh) * uCrossDir;
    if (uMottle > 0.0) {
      vec2 mp = px / uMottleCell + uMottleSeed;
      D += uMottle * 0.035 * vec3(vnoise(mp) - 0.5, vnoise(mp + 37.1) - 0.5, vnoise(mp - 21.7) - 0.5) * 2.0;
    }
    cl = pow(vec3(10.0), -D);
  }

  // Grain, multiplied in density: each dye layer's density D = -log10(T)
  // fluctuates with sigma growing as sqrt(D) — so dense (dark) areas carry
  // coarser grain, highlights stay cleaner. Mean-preserving in density.
  if (uGrain > 0.0 && uGrainType > 0.5) {
    float l = luma(cl);
    float zs = 1.0 - smoothstep(0.08, 0.35, l), zh = smoothstep(0.5, 0.85, l);
    float zone = zs * uZone.x + max(0.0, 1.0 - zs - zh) * uZone.y + zh * uZone.z;
    {
      // Crystals: each layer is a field of discs; blue-sensitive crystals are the largest
      // Dye clouds sized by gauge; the layers share most clouds, the blue layer's are larger
      vec3 D = -log(max(cl, vec3(1e-3))) / log(10.0);
      float r0 = max(0.45, uGrainCell * 0.6);
      float fl = crystal(px, dot(D, vec3(0.3, 0.5, 0.2)), r0, 3.0);
      vec3 f = vec3(fl);
      if (uMono < 0.5) f.b = mix(fl, crystal(px, D.b, r0 * 1.35, 4.0), 0.15);
      float amt = clamp(uGrain * 0.32 * zone, 0.0, 1.0);
      D *= 1.0 + amt * (f - 1.0);
      cl = pow(vec3(10.0), -D);
    }
  }
  // Print grain: the print stock's own, finer grain; it doesn't follow the camera gauge
  if (uPrintGrain > 0.0) {
    vec3 D = -log(max(cl, vec3(1e-3))) / log(10.0);
    float n = grainField(px, uPrintCell, 9.0);
    float sg = uPrintGrain * 0.045;
    D += sg * n * sqrt(D + 0.06) + 0.5 * 2.302585 * sg * sg * (D + 0.06);
    cl = pow(vec3(10.0), -D);
  }
  c = clamp(toSrgb(cl), 0.0, 1.0);

  // Digital sensor noise: fine, per pixel, some colour, strongest in the shadows (not film grain)
  if (uNoise > 0.0) {
    vec2 np = floor(px) + fract(uSeed * 0.137) * 113.0;
    float nl = hash(np) + hash(np + 7.3) - 1.0;
    vec3 nc = vec3(hash(np + 1.7), hash(np + 3.1), hash(np + 5.9)) - 0.5;
    float ll = luma(c);
    c = clamp(c + uNoise * (0.05 * nl + 0.035 * nc) * (1.0 - 0.7 * ll), 0.0, 1.0);
  }

  if (uTape > 0.0 && inside) c = tapePlayback(c, Q);

  // Date stamp: orange LED digits printed into the corner
  if (uStamp > 0.5) {
    vec2 P = Q * uImgPx * uFrameRect.zw;                 // picture pixels
    vec2 sz = uImgPx * uFrameRect.zw;
    float H = uStampH, cw = H * 0.62, adv = H * 0.78;
    float W = adv * uStampN;
    vec2 org = vec2(uStampAt.x < 0.5 ? sz.x * 0.045 : sz.x - sz.x * 0.045 - W, uStampAt.y < 0.5 ? sz.y * 0.045 : sz.y - sz.y * 0.045 - H);
    vec2 lp = P - org;
    if (lp.x > -H && lp.y > -H && lp.x < W + H && lp.y < H * 2.0) {
      float dmin = 1e3;
      for (int i = 0; i < 9; i++) {
        if (float(i) >= uStampN) break;
        vec2 cp = (lp - vec2(float(i) * adv, 0.0)) / vec2(cw, H);
        cp.x += 0.12 * (1.0 - cp.y);                           // slight lean
        dmin = min(dmin, sevenSeg(cp, int(uStampD[i])) * H);
      }
      float th = H * 0.075;
      float core = 1.0 - smoothstep(th * 0.6, th * 1.25, dmin);
      float halo = exp(-dmin * dmin / (2.0 * (H * 0.18) * (H * 0.18))) * 0.45;
      vec3 led = vec3(1.0, 0.5, 0.14);
      c = mix(c, vec3(1.0, 0.72, 0.42), core * 0.92);
      c = 1.0 - (1.0 - c) * (1.0 - led * halo * 0.6);
    }
  }

  // Before/after: left of the split line shows the untouched source (no look, no texture)
  if ((uSplit >= 0.0 || uBefore > 0.0) && inside) {
    float b = uBefore;
    if (uSplit >= 0.0 && (q.x - uSplit) * uImgPx.x + (q.y - 0.5) * uImgPx.y * uSplitTan < 0.0) b = 1.0;
    if (b > 0.0) c = mix(c, clamp(srcTex(still).rgb, 0.0, 1.0), b);
  }

  // Skin mask overlay (Develop only): the picture greyed, skin tinted pink
  if (uSkinShow > 0.5 && inside) c = mix(vec3(luma(c)) * 0.55, vec3(1.0, 0.28, 0.62), skinM * 0.85);

  // The border, drawn over everything outside the picture window
  if (uFrame > 0.5 && !inside) {
    float pn = hash(floor((vUv - uCrop.xy) / uTexel)) - 0.5;
    c = uFrame < 1.5 ? vec3(0.055 + pn * 0.01) : vec3(0.95, 0.94, 0.915) + pn * 0.012;
  }

  // Device emulation (display-referred approximation)
  c = pow(c, vec3(uDevGamma));
  float l = luma(c);
  c = mix(vec3(l), c, uDevSat);
  c *= uDevWb;
  c = uDevBlack + c * (uDevWhite - uDevBlack);
  outColor = vec4(clamp(c, 0.0, 1.0), 1.0);
}`;

export interface RenderState extends Partial<TextureState> {
  grain: number; grainSize: number; halation: number; halationRadius: number;
  /** 0..1: gentle blur that softens over-sharpened detail. */
  softness?: number;
  /** 0..1: corner darkening. */
  vignette?: number;
  crop: [number, number, number, number];
  device: DeviceProfile | null;
  seed: number;
  /**
   * The shot's own seed, fixed for a whole clip (seed moves every frame so grain
   * moves). Things that must not jump between frames, such as the side a glow
   * leak comes in from, use this. Defaults to seed (photos).
   */
  clipSeed?: number;
  /** Lines of video tape down the picture; thumbnails use fewer so the lines still show. */
  tapeLines?: number;
  /** Enlarges the on-screen text, for thumbnails. */
  tapeTextScale?: number;
  /** Kept for callers; texture is now sized as a fraction of the frame. */
  outScale?: number;
  /** Cheaper scatter while the user is dragging a slider. */
  fast?: boolean;
  /** Before/after split (0..1 across the output, measured at mid-height): left shows the untouched source. Omit for off. */
  split?: number;
  /** Tilt of the split line: horizontal shift per unit of height (tan of the angle). */
  splitTan?: number;
  /** 0..1: crossfade the whole frame toward the untouched source (1 = before). */
  before?: number;
  /** Adaptive skin: protect, auto balance, mask overlay (see skin.ts). Omit for off. */
  skin?: SkinRender;
  /** Straighten and flip: [angle (radians), flip x (±1), flip y (±1)] (see orientFor). Omit for upright. */
  orient?: [number, number, number];
}

/** The zoom that keeps a w×h frame rotated by a inside the picture (no empty corners). */
export function orientZoom(a: number, w: number, h: number): number {
  const c = Math.abs(Math.cos(a)), s = Math.abs(Math.sin(a));
  return Math.max((w * c + h * s) / Math.max(w, 1e-6), (w * s + h * c) / Math.max(h, 1e-6));
}

export type Target = { fb: WebGLFramebuffer; tex: WebGLTexture; w: number; h: number };
/** Frame-wide textures shared by every tile of one render. */
export type FrameGlobals = Record<"halTex" | "halTexN" | "halTex3" | "bloomTex" | "mistTex" | "glowTex" | "smearTex" | "difBTex" | "skinTex", WebGLTexture> & { dif: (typeof DIFFUSION)[string] };

export class LabRenderer {
  readonly gl: WebGL2RenderingContext;
  private prog: WebGLProgram;
  private progSrc: WebGLProgram;
  private progBlur: WebGLProgram;
  private progSkin: WebGLProgram;
  private locSkin: Record<string, WebGLUniformLocation | null> = {};
  private srcLutTex: WebGLTexture;
  private srcLutData: Float32Array | null = null;
  private srcLutSize = 2;
  private imgTex: WebGLTexture;
  private lutTex: WebGLTexture;
  private lutSize = 33;
  /** CPU copy of the look LUT (deep skin detail measures the look's light-skin ratio from it). */
  private lutData: Float32Array | null = null;
  private imgW = 1; private imgH = 1;
  /** Tiled rendering: imgTex (or tileTex) holds this part of the frame (UV). */
  private srcRect: [number, number, number, number] = [0, 0, 1, 1];
  private tiled = false;
  private loc: Record<string, WebGLUniformLocation | null> = {};
  private locSrc: Record<string, WebGLUniformLocation | null> = {};
  private locBlur: Record<string, WebGLUniformLocation | null> = {};
  private targets = new Map<string, Target>();
  private floatTargets: boolean;
  private black: WebGLTexture;
  private noiseTex: WebGLTexture;
  private headTex: WebGLTexture;
  private tapeTex: WebGLTexture;
  private tapeKey = "";
  private headSize = 0;
  private grainNorm = 1;

  constructor(readonly canvas: HTMLCanvasElement) {
    const gl = canvas.getContext("webgl2", { preserveDrawingBuffer: true, premultipliedAlpha: false });
    if (!gl) throw new Error("This browser doesn't support WebGL2, which Kinora needs.");
    this.gl = gl;
    this.floatTargets = !!gl.getExtension("EXT_color_buffer_float") || !!gl.getExtension("EXT_color_buffer_half_float");
    const sh = (type: number, src: string) => {
      const s = gl.createShader(type)!; gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) || "shader error");
      return s;
    };
    const link = (vs: string, fs: string) => {
      const p = gl.createProgram()!;
      gl.attachShader(p, sh(gl.VERTEX_SHADER, vs)); gl.attachShader(p, sh(gl.FRAGMENT_SHADER, fs));
      gl.bindAttribLocation(p, 0, "aPos");
      gl.linkProgram(p);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) || "link error");
      return p;
    };
    this.prog = link(VERT, FRAG);
    this.progSrc = link(VERT_FS_R, FRAG_SRC);
    this.progBlur = link(VERT_FS, FRAG_BLUR);
    this.progSkin = link(VERT_FS_R, FRAG_SKIN);
    const names = ["uHeadLut", "uHead", "uHeadSize", "uGrainNorm", "uImage", "uHalTex", "uHalTexN", "uHalTex3", "uBloomTex", "uNoiseTex", "uDifBTex", "uNoiseOff",
      "uLeakKind", "uLeakEdge", "uLeakSize", "uLeakAlong", "uLeakT", "uSprocket", "uSprocketPitch", "uLeakSeed", "uLeakF", "uHalW", "uHalA", "uDifW",
      "uDifP", "uDifMode", "uDir", "uDirR", "uGrainK", "uGrainPx", "uGrainArea", "uDmax", "uGrainType", "uClump", "uPrintGrain", "uPrintCell", "uCross", "uMottle", "uMottleSeed", "uMottleCell", "uFlick", "uEdge", "uZone", "uCrossDir", "uLut", "uLutSize", "uTexel", "uCrop", "uOrient", "uLongEdge", "uSeed", "uGrain", "uGrainCell", "uMono",
      "uHalation", "uBloom", "uIrr", "uMtfR", "uMtfMix", "uAcut", "uAber", "uBleed", "uFog", "uLeak", "uWeave", "uLeakPos", "uVignette",
      "uDevGamma", "uDevBlack", "uDevWhite", "uDevSat", "uDevWb",
      "uMistTex", "uGlowTex", "uSmearTex", "uCornerSoft", "uDist", "uFalloff", "uFlare", "uMist", "uGlow", "uSmear", "uNoise", "uFlash",
      "uFrame", "uFrameR", "uFrameRect", "uFrameSrc", "uImgPx", "uStamp", "uStampN", "uStampH", "uStampD", "uStampAt", "uSplit", "uSplitTan", "uBefore",
      "uSrcLut", "uSkinTex", "uSrcLutSize", "uSkin", "uOut", "uSrc", "uSkinProtect", "uSkinBal", "uSkinRange", "uSkinShow", "uSkinDeep", "uSkinDeepRef", ...TAPE_UNIFORMS];
    for (const n of names) this.loc[n] = gl.getUniformLocation(this.prog, n);
    for (const n of ["uImage", "uStep", "uMode", "uSrc", "uOut"]) this.locSrc[n] = gl.getUniformLocation(this.progSrc, n);
    for (const n of ["uTex", "uDir", "uSigma"]) this.locBlur[n] = gl.getUniformLocation(this.progBlur, n);
    for (const n of ["uImage", "uSrcLut", "uSrcLutSize", "uSkinRange", "uStep", "uSrc", "uOut"]) this.locSkin[n] = gl.getUniformLocation(this.progSkin, n);

    const buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

    this.imgTex = gl.createTexture()!;
    this.lutTex = gl.createTexture()!;
    this.black = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, this.black);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0, 255]));
    this.noiseTex = makeNoiseTexture(gl);
    this.tapeTex = gl.createTexture()!;
    this.headTex = gl.createTexture()!;
    this.upload3d(this.headTex, 13, new Float32Array(24), 2);
    // The source LUT sampler always needs a 3D texture bound, even with skin off
    this.srcLutTex = gl.createTexture()!;
    this.upload3d(this.srcLutTex, 8, new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0, 1, 1, 0, 0, 0, 1, 1, 0, 1, 0, 1, 1, 1, 1, 1]), 2);
  }

  /** Tape settings and the recorder's on-screen text (redrawn only when it changes). */
  private bindTape(s: RenderState, w: number, h: number) {
    const gl = this.gl, L = this.loc, text = s.tapeText ?? "none", on = (s.tape ?? 0) > 0;
    gl.uniform1f(L.uTape, s.tape ?? 0);
    gl.uniform1f(L.uTapeN, s.tapeLines ?? tapeLines(w, h));
    gl.uniform1f(L.uTapeW, s.crop[2]);
    gl.uniform1f(L.uTapeText, on && text !== "none" ? 1 : 0);
    gl.uniform1i(L.uTapeTex, 14);
    gl.activeTexture(gl.TEXTURE14);
    if (!on || text === "none") { gl.bindTexture(gl.TEXTURE_2D, this.black); return; }
    gl.bindTexture(gl.TEXTURE_2D, this.tapeTex);
    const key = `${text}|${s.stampDate ?? ""}|${(w / h).toFixed(3)}|${s.tapeTextScale ?? 1}`;
    if (key === this.tapeKey) return;
    this.tapeKey = key;
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, drawTapeText(text, s.stampDate ?? "", w, h, s.tapeTextScale));
    for (const f of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, f, gl.LINEAR);
    for (const f of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, f, gl.CLAMP_TO_EDGE);
  }

  private upload3d(tex: WebGLTexture, unit: number, data: Float32Array, size: number) {
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_3D, tex);
    // Half floats keep the LUT filterable on every WebGL2 device (float32 linear filtering is optional)
    // Read the float bits straight from the LUT's buffer: no allocation per value
    const bits = new Uint32Array(data.buffer, data.byteOffset, data.length);
    const half = new Uint16Array(data.length);
    for (let i = 0; i < data.length; i++) half[i] = halfBits(bits[i]);
    // Rows of an odd-sized RGB16F LUT (33 × 6 bytes) aren't 4-byte aligned; WebGL rejects the upload otherwise
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage3D(gl.TEXTURE_3D, 0, gl.RGB16F, size, size, size, 0, gl.RGB, gl.HALF_FLOAT, half);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    for (const w of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T, gl.TEXTURE_WRAP_R]) gl.texParameteri(gl.TEXTURE_3D, w, gl.CLAMP_TO_EDGE);
  }

  /** The neutral source rendering the skin mask reads (re-uploaded only when it changes). */
  private setSrcLut(data: Float32Array, size: number) {
    if (this.srcLutData === data) return;
    this.srcLutData = data; this.srcLutSize = size;
    this.upload3d(this.srcLutTex, 8, data, size);
  }

  /** Skin mask: likelihood of the neutral source at reduced resolution, then a soft blur. */
  private skinMask(sk: SkinRender, fast: boolean): WebGLTexture {
    const gl = this.gl;
    const factor = (fast ? 8 : 4) * this.bigFrame();
    const w = Math.max(8, Math.round(this.imgW / factor)), h = Math.max(8, Math.round(this.imgH / factor));
    const a = this.target("skinA", w, h), b = this.target("skinB", w, h);
    if (!this.prefilled.has("skin")) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, a.fb); gl.viewport(0, 0, w, h);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.imgTex);
      this.skinPass(sk.range, factor, [0, 0, 1, 1], [0, 0, 1, 1]);
    }
    gl.viewport(0, 0, w, h);
    // Feather: sigma about 0.6% of the long edge, so a face reads as one soft region
    const sigmaPx = Math.max(0.8, 0.006 * Math.max(w, h));
    const stepPx = Math.max(1, sigmaPx * 3 / 12);
    gl.useProgram(this.progBlur);
    gl.activeTexture(gl.TEXTURE0);
    gl.uniform1i(this.locBlur.uTex, 0);
    gl.uniform1f(this.locBlur.uSigma, sigmaPx / stepPx);
    gl.bindFramebuffer(gl.FRAMEBUFFER, b.fb); gl.bindTexture(gl.TEXTURE_2D, a.tex);
    gl.uniform2f(this.locBlur.uDir, stepPx / w, 0); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.bindFramebuffer(gl.FRAMEBUFFER, a.fb); gl.bindTexture(gl.TEXTURE_2D, b.tex);
    gl.uniform2f(this.locBlur.uDir, 0, stepPx / h); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return a.tex;
  }

  /** Upload a still, or the current frame of a playing video (call once per frame). */
  setImage(src: TexImageSource, w = (src as { width: number }).width, h = (src as { height: number }).height) {
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.imgTex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    this.imgW = w; this.imgH = h;
    this.tiled = false; this.srcRect = [0, 0, 1, 1];
  }

  /**
   * Tiled rendering, for frames larger than one texture: fullW x fullH is the
   * size of the frame the tiles come from. Then prefill (the frame-wide
   * textures, from full-resolution tiles), globals, and setTile + drawTile per tile.
   */
  beginTiles(fullW: number, fullH: number) {
    this.imgW = fullW; this.imgH = fullH;
    this.tiled = true; this.srcRect = [0, 0, 1, 1];
  }

  private srcPass(kind: string, factor: number, src: [number, number, number, number], out: [number, number, number, number]) {
    const gl = this.gl;
    gl.useProgram(this.progSrc);
    gl.uniform1i(this.locSrc.uImage, 0);
    gl.uniform2f(this.locSrc.uStep, factor * 0.25 / this.imgW, factor * 0.25 / this.imgH);
    gl.uniform1f(this.locSrc.uMode, kind === "bloom" || kind === "glow" ? 1 : kind === "smear" ? 3 : 0);
    gl.uniform4fv(this.locSrc.uSrc, src); gl.uniform4fv(this.locSrc.uOut, out);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }
  private skinPass(range: number, factor: number, src: [number, number, number, number], out: [number, number, number, number]) {
    const gl = this.gl;
    gl.useProgram(this.progSkin);
    gl.activeTexture(gl.TEXTURE8); gl.bindTexture(gl.TEXTURE_3D, this.srcLutTex);
    gl.activeTexture(gl.TEXTURE0);
    gl.uniform1i(this.locSkin.uImage, 0); gl.uniform1i(this.locSkin.uSrcLut, 8);
    gl.uniform1f(this.locSkin.uSrcLutSize, this.srcLutSize);
    gl.uniform1f(this.locSkin.uSkinRange, range);
    gl.uniform2f(this.locSkin.uStep, factor * 0.25 / this.imgW, factor * 0.25 / this.imgH);
    gl.uniform4fv(this.locSkin.uSrc, src); gl.uniform4fv(this.locSkin.uOut, out);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  /** The downsampled sources globals() blurs: target key, factor, size. Mirrors globals() and skinMask(). */
  private downsampleJobs(s: RenderState) {
    const big = this.bigFrame(), f = (n: number) => n * big;
    const jobs: { kind: string; factor: number }[] = [];
    if (s.halation > 0) jobs.push({ kind: "hal", factor: f(s.fast ? 8 : 4) });
    if ((s.bloom ?? 0) > 0 || (s.flare ?? 0) > 0) jobs.push({ kind: "bloom", factor: f(s.fast ? 32 : 16) });
    if ((s.mist ?? 0) > 0) jobs.push({ kind: "mist", factor: f(s.fast ? 8 : 4) }, { kind: "difB", factor: f(s.fast ? 32 : 16) });
    if ((s.glow ?? 0) > 0) jobs.push({ kind: "glow", factor: f(s.fast ? 16 : 8) });
    if ((s.smear ?? 0) > 0) jobs.push({ kind: "smear", factor: f(s.fast ? 8 : 4) });
    if (s.skin) jobs.push({ kind: "skin", factor: f(s.fast ? 8 : 4) });
    return jobs.map(j => ({ ...j, w: Math.max(8, Math.round(this.imgW / j.factor)), h: Math.max(8, Math.round(this.imgH / j.factor)) }));
  }

  /**
   * Fill the downsampled sources of halation, bloom, diffusion, glow, smear and
   * the skin mask from the full-resolution frame, a piece at a time, so they
   * match a single-pass render exactly even when the frame is far larger than
   * one texture. `src` is any picture of the frame (the source photo; for a
   * film upscale its smaller original); tile(x, y, w, h) returns that part of it.
   */
  async prefill(s: RenderState, src: { w: number; h: number; tile: (x: number, y: number, w: number, h: number) => Promise<TexImageSource & { close?: () => void }> }, maxTexture: number) {
    const gl = this.gl;
    this.prefilled.clear();
    const jobs = this.downsampleJobs(s);
    if (!jobs.length) return;
    if (s.skin) this.setSrcLut(s.skin.lut, s.skin.lutSize);
    for (const j of jobs) this.target(j.kind + "A", j.w, j.h);
    // Taps reach factor / 4 frame pixels either side of a target pixel's centre
    const sx = src.w / this.imgW;
    const margin = Math.ceil(Math.max(...jobs.map(j => j.factor)) / 4 * sx) + 2;
    const S = Math.max(256, Math.min(maxTexture, 4096) - 2 * margin);
    for (let y = 0; y < src.h; y += S) for (let x = 0; x < src.w; x += S) {
      const cw = Math.min(S, src.w - x), ch = Math.min(S, src.h - y);
      const rx = Math.max(0, x - margin), ry = Math.max(0, y - margin);
      const rw = Math.min(src.w, x + cw + margin) - rx, rh = Math.min(src.h, y + ch + margin) - ry;
      const img = await src.tile(rx, ry, rw, rh);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.imgTex);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
      for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
      img.close?.();
      const uvSrc: [number, number, number, number] = [rx / src.w, ry / src.h, rw / src.w, rh / src.h];
      for (const j of jobs) {
        // Target pixels whose centres fall in this tile's core
        const i0 = Math.ceil(x / src.w * j.w - 0.5), i1 = Math.ceil((x + cw) / src.w * j.w - 0.5);
        const k0 = Math.ceil(y / src.h * j.h - 0.5), k1 = Math.ceil((y + ch) / src.h * j.h - 0.5);
        if (i1 <= i0 || k1 <= k0) continue;
        const t = this.target(j.kind + "A", j.w, j.h);
        gl.bindFramebuffer(gl.FRAMEBUFFER, t.fb);
        gl.viewport(i0, k0, i1 - i0, k1 - k0);
        const out: [number, number, number, number] = [i0 / j.w, k0 / j.h, (i1 - i0) / j.w, (k1 - k0) / j.h];
        gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.imgTex);
        if (j.kind === "skin") this.skinPass(s.skin!.range, j.factor, uvSrc, out);
        else this.srcPass(j.kind, j.factor, uvSrc, out);
      }
      await new Promise(res => setTimeout(res, 0));
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    for (const j of jobs) this.prefilled.add(j.kind);
  }
  private prefilled = new Set<string>();

  /**
   * The source pixels for the next tile: `rect` (x, y, w, h in full-source
   * pixels) of the frame. Either an image to upload, or a texture already on
   * this context (e.g. an upscaled tile).
   */
  setTile(src: TexImageSource | WebGLTexture, rect: [number, number, number, number]) {
    const gl = this.gl;
    if (src instanceof WebGLTexture) this.tileTex = src;
    else {
      this.tileTex = null;
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.imgTex);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src);
      for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    }
    this.srcRect = [rect[0] / this.imgW, rect[1] / this.imgH, rect[2] / this.imgW, rect[3] / this.imgH];
  }
  private tileTex: WebGLTexture | null = null;

  /** Scatter and skin targets stop growing past an 8192-px frame (what one texture held), so huge exports don't need gigabytes for blurs. */
  private bigFrame() { return Math.max(1, Math.max(this.imgW, this.imgH) / 8192); }

  /** An offscreen target for tiles: 8-bit, or 32-bit float for 16-bit files (null when this device can't render float). */
  outputTarget(w: number, h: number, float: boolean): Target | null {
    const gl = this.gl;
    const key = float ? "out32" : "out8";
    let t = this.targets.get(key);
    if (t && t.w === w && t.h === h) return t;
    if (t) { gl.deleteFramebuffer(t.fb); gl.deleteTexture(t.tex); this.targets.delete(key); }
    if (float && !gl.getExtension("EXT_color_buffer_float")) return null;
    const tex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, float ? gl.RGBA32F : gl.RGBA8, w, h, 0, gl.RGBA, float ? gl.FLOAT : gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    const fb = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    const ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    if (!ok) { gl.deleteFramebuffer(fb); gl.deleteTexture(tex); return null; }
    t = { fb, tex, w, h };
    this.targets.set(key, t);
    return t;
  }

  /**
   * The look LUT, and optionally its headroom LUT (bakeHeadLut) for leak exposure
   * above source white; without one, exposure stops at the LUT's white face.
   */
  setLut(data: Float32Array, size: number, head?: { data: Float32Array; size: number } | null) {
    this.lutSize = size; this.lutData = data;
    this.upload3d(this.lutTex, 1, data, size);
    this.grainNorm = grainNormFor(data, size);
    if (head !== undefined) this.setHeadLut(head);
  }

  /** Headroom LUT for exposure above source white (null: none). */
  setHeadLut(head: { data: Float32Array; size: number } | null) {
    if (!head) { this.headSize = 0; return; }
    this.headSize = head.size;
    this.upload3d(this.headTex, 13, head.data, head.size);
  }

  get sourceSize() { return { w: this.imgW, h: this.imgH }; }

  private target(key: string, w: number, h: number): Target {
    const gl = this.gl;
    let t = this.targets.get(key);
    if (t && t.w === w && t.h === h) return t;
    if (t) { gl.deleteFramebuffer(t.fb); gl.deleteTexture(t.tex); }
    const tex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    if (this.floatTargets) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.HALF_FLOAT, null);
    else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const fb = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE && this.floatTargets) {
      // Some drivers advertise float targets but can't render to them: fall back to 8-bit
      this.floatTargets = false;
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.deleteFramebuffer(fb); gl.deleteTexture(tex);
      return this.target(key, w, h);
    }
    t = { fb, tex, w, h };
    this.targets.set(key, t);
    return t;
  }

  /** Blur an existing scatter target again by sigma (a Gaussian of a Gaussian: the widths add in quadrature). */
  private reblur(fromKind: string, kind: string, sigmaFrac: number): WebGLTexture {
    const gl = this.gl;
    const src = this.targets.get(fromKind + "A")!;
    const w = src.w, h = src.h;
    const a = this.target(kind + "A", w, h), b = this.target(kind + "B", w, h);
    const sigmaPx = Math.max(0.8, sigmaFrac * Math.max(w, h));
    const stepPx = Math.max(1, sigmaPx * 3 / 12);
    gl.useProgram(this.progBlur);
    gl.activeTexture(gl.TEXTURE0);
    gl.uniform1i(this.locBlur.uTex, 0);
    gl.uniform1f(this.locBlur.uSigma, sigmaPx / stepPx);
    gl.viewport(0, 0, w, h);
    gl.bindFramebuffer(gl.FRAMEBUFFER, b.fb); gl.bindTexture(gl.TEXTURE_2D, src.tex);
    gl.uniform2f(this.locBlur.uDir, stepPx / w, 0); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.bindFramebuffer(gl.FRAMEBUFFER, a.fb); gl.bindTexture(gl.TEXTURE_2D, b.tex);
    gl.uniform2f(this.locBlur.uDir, 0, stepPx / h); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return a.tex;
  }

  /** Blurred scatter source: downsample (scene light or whole frame) then a separable Gaussian. */
  private scatter(kind: "hal" | "bloom" | "mist" | "difB" | "glow" | "smear", baseFactor: number, sigmaFrac: number): WebGLTexture {
    const gl = this.gl;
    const factor = baseFactor * this.bigFrame();
    const w = Math.max(8, Math.round(this.imgW / factor)), h = Math.max(8, Math.round(this.imgH / factor));
    const a = this.target(kind + "A", w, h), b = this.target(kind + "B", w, h);
    // Downsample (unless already filled from full-resolution tiles)
    if (!this.prefilled.has(kind)) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, a.fb); gl.viewport(0, 0, w, h);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.imgTex);
      this.srcPass(kind, factor, [0, 0, 1, 1], [0, 0, 1, 1]);
    }
    gl.viewport(0, 0, w, h);
    // Blur: sigma as a fraction of the long edge, in target pixels; taps spaced to cover ±3 sigma
    const sigmaPx = Math.max(0.8, sigmaFrac * Math.max(w, h));
    const stepPx = Math.max(1, sigmaPx * 3 / 12);
    gl.useProgram(this.progBlur);
    gl.uniform1i(this.locBlur.uTex, 0);
    if (kind === "smear") {
      // Vertical only: a short pass to widen the source, then a long one down the column
      const s1 = Math.max(0.8, 0.012 * h), st1 = Math.max(1, s1 * 3 / 12);
      gl.uniform1f(this.locBlur.uSigma, s1 / st1);
      gl.bindFramebuffer(gl.FRAMEBUFFER, b.fb); gl.bindTexture(gl.TEXTURE_2D, a.tex);
      gl.uniform2f(this.locBlur.uDir, 0, st1 / h); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      const s2 = Math.max(1, sigmaFrac * h), st2 = Math.max(1, s2 * 3 / 12);
      gl.uniform1f(this.locBlur.uSigma, s2 / st2);
      gl.bindFramebuffer(gl.FRAMEBUFFER, a.fb); gl.bindTexture(gl.TEXTURE_2D, b.tex);
      gl.uniform2f(this.locBlur.uDir, 0, st2 / h); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      return a.tex;
    }
    // Wide halation blurs (small gauges) skip texels between taps; pre-filter the scene
    // light to the tap spacing first, or small lamps leave a dotted ring (widths add in quadrature)
    let main = sigmaPx;
    if (kind === "hal" && stepPx > 1.5) {
      const s0 = stepPx, st0 = Math.max(1, s0 * 3 / 12);
      gl.uniform1f(this.locBlur.uSigma, s0 / st0);
      gl.bindFramebuffer(gl.FRAMEBUFFER, b.fb); gl.bindTexture(gl.TEXTURE_2D, a.tex);
      gl.uniform2f(this.locBlur.uDir, st0 / w, 0); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      gl.bindFramebuffer(gl.FRAMEBUFFER, a.fb); gl.bindTexture(gl.TEXTURE_2D, b.tex);
      gl.uniform2f(this.locBlur.uDir, 0, st0 / h); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      main = Math.sqrt(Math.max(0.64, sigmaPx * sigmaPx - s0 * s0));
    }
    const mainStep = Math.max(1, main * 3 / 12);
    gl.uniform1f(this.locBlur.uSigma, main / mainStep);
    gl.bindFramebuffer(gl.FRAMEBUFFER, b.fb);
    gl.bindTexture(gl.TEXTURE_2D, a.tex);
    gl.uniform2f(this.locBlur.uDir, mainStep / w, 0);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.bindFramebuffer(gl.FRAMEBUFFER, a.fb);
    gl.bindTexture(gl.TEXTURE_2D, b.tex);
    gl.uniform2f(this.locBlur.uDir, 0, mainStep / h);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return a.tex;
  }

  render(s: RenderState, outW: number, outH: number) {
    this.draw(s, outW, outH, this.globals(s), null);
  }

  /** Frame-wide textures (scatter, skin mask) for a render; build once, then draw any number of tiles with them. */
  globals(s: RenderState): FrameGlobals {
    const gauge = (s.gauge ?? "35") as Gauge;
    // Scatter sources (only when used)
    let halTex = this.black, halTexN = this.black, halTex3 = this.black, bloomTex = this.black;
    if (s.halation > 0) {
      // First bounce: the base thickness sets the radius in millimetres, so it is a
      // larger share of a small frame. Later bounces: the same Gaussian again (sigma sqrt k).
      const sig = halationSigma(gauge, s.halationRadius);
      halTex = this.scatter("hal", s.fast ? 8 : 4, sig);
      halTexN = this.reblur("hal", "hal2", sig);
      halTex3 = s.fast ? halTexN : this.reblur("hal2", "hal3", sig);
    }
    if ((s.bloom ?? 0) > 0 || (s.flare ?? 0) > 0) bloomTex = this.scatter("bloom", s.fast ? 32 : 16, 0.05);
    let mistTex = this.black, glowTex = this.black, smearTex = this.black, difBTex = this.black;
    const dif = DIFFUSION[s.mistType ?? "black"] ?? DIFFUSION.black;
    const spreadK = 0.5 + (s.mistSpread ?? 0.5);
    if ((s.mist ?? 0) > 0) {
      mistTex = this.scatter("mist", s.fast ? 8 : 4, dif.halo * spreadK);
      difBTex = this.scatter("difB", s.fast ? 32 : 16, dif.bloom * spreadK);
    }
    if ((s.glow ?? 0) > 0) glowTex = this.scatter("glow", s.fast ? 16 : 8, 0.022);
    if ((s.smear ?? 0) > 0) smearTex = this.scatter("smear", s.fast ? 8 : 4, 0.22);
    const sk = s.skin;
    let skinTex = this.black;
    if (sk) { this.setSrcLut(sk.lut, sk.lutSize); skinTex = this.skinMask(sk, !!s.fast); }
    this.prefilled.clear();
    return { halTex, halTexN, halTex3, bloomTex, mistTex, glowTex, smearTex, difBTex, skinTex, dif };
  }

  /**
   * Draw one tile of the frame: output pixels tile.x .. x+w, tile.y .. y+h (y down)
   * of an outW x outH frame, into `target` (an outputTarget). The source part
   * set with setTile must cover every pixel the tile reads (see tileApron).
   */
  drawTile(s: RenderState, outW: number, outH: number, g: FrameGlobals, tile: { x: number; y: number; w: number; h: number }, target: Target) {
    this.draw(s, outW, outH, g, { ...tile, target });
  }

  private draw(s: RenderState, outW: number, outH: number, g: FrameGlobals, tile: { x: number; y: number; w: number; h: number; target: Target } | null) {
    const gl = this.gl, L = this.loc, d = s.device;
    const gauge = (s.gauge ?? "35") as Gauge;
    const gs = GAUGE_SCALE[gauge] ?? GAUGE_SCALE["35"];
    const visW = this.imgW * s.crop[2], visH = this.imgH * s.crop[3];
    const longEdge = Math.max(visW, visH);
    const { halTex, halTexN, halTex3, bloomTex, mistTex, glowTex, smearTex, difBTex, skinTex, dif } = g;
    const sk = s.skin;
    if (tile) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, tile.target.fb);
      gl.viewport(0, 0, tile.w, tile.h);
    } else {
      if (this.canvas.width !== outW || this.canvas.height !== outH) { this.canvas.width = outW; this.canvas.height = outH; }
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, outW, outH);
    }
    gl.useProgram(this.prog);
    gl.uniform4f(L.uOut, tile ? tile.x / outW : 0, tile ? tile.y / outH : 0, tile ? tile.w / outW : 1, tile ? tile.h / outH : 1);
    gl.uniform4fv(L.uSrc, this.srcRect);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.tiled && this.tileTex ? this.tileTex : this.imgTex);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_3D, this.lutTex);
    gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, halTex);
    gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, bloomTex);
    gl.activeTexture(gl.TEXTURE4); gl.bindTexture(gl.TEXTURE_2D, halTexN);
    gl.activeTexture(gl.TEXTURE5); gl.bindTexture(gl.TEXTURE_2D, mistTex);
    gl.activeTexture(gl.TEXTURE6); gl.bindTexture(gl.TEXTURE_2D, glowTex);
    gl.activeTexture(gl.TEXTURE7); gl.bindTexture(gl.TEXTURE_2D, smearTex);
    gl.activeTexture(gl.TEXTURE8); gl.bindTexture(gl.TEXTURE_3D, this.srcLutTex);
    gl.activeTexture(gl.TEXTURE9); gl.bindTexture(gl.TEXTURE_2D, skinTex);
    gl.activeTexture(gl.TEXTURE10); gl.bindTexture(gl.TEXTURE_2D, halTex3);
    gl.activeTexture(gl.TEXTURE11); gl.bindTexture(gl.TEXTURE_2D, this.noiseTex);
    gl.activeTexture(gl.TEXTURE12); gl.bindTexture(gl.TEXTURE_2D, difBTex);
    gl.activeTexture(gl.TEXTURE13); gl.bindTexture(gl.TEXTURE_3D, this.headTex);
    gl.uniform1i(L.uHalTex3, 10); gl.uniform1i(L.uNoiseTex, 11); gl.uniform1i(L.uDifBTex, 12); gl.uniform1i(L.uHeadLut, 13);
    gl.uniform1f(L.uHead, this.headSize > 0 ? 1 : 0); gl.uniform1f(L.uHeadSize, Math.max(2, this.headSize));
    gl.uniform1f(L.uGrainNorm, this.grainNorm);
    gl.uniform1i(L.uSrcLut, 8); gl.uniform1i(L.uSkinTex, 9);
    gl.uniform1f(L.uSrcLutSize, this.srcLutSize);
    gl.uniform1f(L.uSkin, sk ? 1 : 0);
    gl.uniform1f(L.uSkinProtect, sk?.protect ?? 0);
    gl.uniform1f(L.uSkinBal, sk?.balance ?? 0);
    gl.uniform1f(L.uSkinRange, sk?.range ?? 0.5);
    gl.uniform1f(L.uSkinShow, sk?.show ? 1 : 0);
    const deep = sk && this.lutData ? sk.deep : 0;
    gl.uniform1f(L.uSkinDeep, deep);
    gl.uniform1f(L.uSkinDeepRef, deep > 0 ? deepSkinRef({ data: this.lutData!, size: this.lutSize }, { data: sk!.lut, size: sk!.lutSize }) : 1);
    gl.uniform1i(L.uImage, 0); gl.uniform1i(L.uLut, 1); gl.uniform1i(L.uHalTex, 2); gl.uniform1i(L.uBloomTex, 3); gl.uniform1i(L.uHalTexN, 4);
    gl.uniform1i(L.uMistTex, 5); gl.uniform1i(L.uGlowTex, 6); gl.uniform1i(L.uSmearTex, 7);
    gl.uniform1f(L.uLutSize, this.lutSize);
    gl.uniform2f(L.uTexel, 1 / this.imgW, 1 / this.imgH);
    gl.uniform4fv(L.uCrop, s.crop);
    { const o = s.orient; gl.uniform4f(L.uOrient, o?.[0] ?? 0, o ? orientZoom(o[0], visW, visH) : 1, o?.[1] ?? 1, o?.[2] ?? 1); }
    gl.uniform1f(L.uLongEdge, longEdge);
    gl.uniform1f(L.uSeed, s.seed % 1000);

    // Grain: particle size from gauge (frame-relative) times the user's fine-tune
    gl.uniform1f(L.uGrain, s.grain);
    gl.uniform1f(L.uGrainCell, Math.max(0.6, gs.grain * longEdge * (s.grainSize || 1)));
    gl.uniform1i(L.uMistTex, 5);
    gl.uniform1f(L.uMono, s.mono ? 1 : 0);

    // Resolution: gauge MTF whenever the film texture is on, plus the user's softness
    const soft = s.softness ?? 0;
    const filmOn = s.grain > 0 ? 1 : 0;
    // Softness keeps its old radius; the gauge's own falloff applies when grain (film) is on
    const softR = soft > 0 ? (0.35 + 0.9 * soft) * 0.0011 : 0;
    const mtfR = Math.max(0.5, Math.max(softR, gs.mtf * filmOn) * longEdge);
    gl.uniform1f(L.uMtfR, mtfR);
    gl.uniform1f(L.uMtfMix, Math.min(1, soft * 1.25 + filmOn * 0.35));
    gl.uniform1f(L.uIrr, s.irradiation ?? 0);
    gl.uniform1f(L.uAcut, s.acutance ?? 0);
    gl.uniform1f(L.uAber, s.aberration ?? 0);
    // Chroma bleed: tape colour is low-resolution and trails to the right (frame-relative)
    gl.uniform1f(L.uBleed, (s.chromaBleed ?? 0) * 0.006 * longEdge);
    gl.uniform1f(L.uHalation, s.halation);
    gl.uniform1f(L.uBloom, s.bloom ?? 0);
    gl.uniform1f(L.uFog, s.fog ?? 0);
    // Light leak: exposure (source-linear, 1 = source white) at the leak's core
    const lk = s.leak ?? 0;
    const kind = s.leakType === "burn" ? 1 : s.leakType === "lip" ? 2 : 0;
    gl.uniform1f(L.uLeak, leakExposure(lk, kind));
    gl.uniform1f(L.uLeakKind, kind);
    // Base side first: red-sensitive layer, then green, then (behind the yellow filter) blue
    gl.uniform3f(L.uLeakF, LEAK_LAYERS[0], LEAK_LAYERS[1], LEAK_LAYERS[2]);
    const edge = ["bottom", "top", "left", "right"].indexOf(s.leakEdge ?? "bottom");
    gl.uniform1f(L.uLeakEdge, Math.max(0, edge));
    gl.uniform1f(L.uLeakSize, s.leakSize ?? 0.4);
    gl.uniform1f(L.uLeakAlong, s.leakPos ?? 0.35);
    // Drift: a slow phase from the frame clock (photos pass no drift, so their leak never moves)
    gl.uniform1f(L.uLeakT, (s.leakDrift ?? 0) * s.seed * 0.004);
    // The roll: the leak's ragged shape is fixed by its own seed, never by the frame
    const ls = s.leakSeed ?? 0;
    gl.uniform2f(L.uLeakSeed, ls ? fract(Math.sin(ls * 12.9898) * 43758.5453) * 97 : 0, ls ? fract(Math.sin(ls * 78.233) * 12345.678) * 89 : 0);
    gl.uniform1f(L.uSprocket, kind === 0 ? 0 : s.leakSprocket ?? 0);
    // Perforation pitch on the frame's long edge, in output pixels
    gl.uniform1f(L.uSprocketPitch, gs.perfMm / gs.frameMm * Math.max(outW * frameLayout(s.frame ?? "none", outW, outH).rect[2], outH * frameLayout(s.frame ?? "none", outW, outH).rect[3]));
    gl.uniform1f(L.uVignette, s.vignette ?? 0);
    // Gate weave: slow, sub-pixel drift that changes from frame to frame (video only)
    const wv = s.weave ?? 0;
    const t = s.seed;
    const amp = wv * 0.0009;
    gl.uniform2f(L.uWeave, amp * (Math.sin(t * 0.37) * 0.6 + Math.sin(t * 1.13 + 1.7) * 0.4) * s.crop[2],
      amp * 0.7 * (Math.sin(t * 0.29 + 0.4) * 0.6 + Math.sin(t * 0.91 + 2.3) * 0.4) * s.crop[3]);
    // Light leak glow: from the chosen edge, or one picked by the shot's seed (stable for a photo and for every frame of a clip)
    const side = Math.floor(Math.abs(Math.sin(Math.floor(s.clipSeed ?? s.seed) * 12.9898) * 43758.5453) % 4);
    const lp = s.leakPos ?? 0.35;
    const glowAt: [number, number] = s.leakEdge
      ? ({ bottom: [lp, 1.1], top: [lp, -0.15], left: [-0.1, lp], right: [1.1, lp] } as const)[s.leakEdge] as [number, number]
      : ([[-0.1, 0.3], [1.1, 0.25], [0.3, -0.15], [0.75, 1.1]] as [number, number][])[side];
    gl.uniform2f(L.uLeakPos, glowAt[0], glowAt[1]);

    // Grain options
    gl.uniform1f(L.uGrainType, s.grainType === "crystal" ? 1 : 0);
    gl.uniform1f(L.uClump, s.clump ?? 0);
    gl.uniform3f(L.uZone, s.grainShadows ?? 1, s.grainMids ?? 1, s.grainHighs ?? 1);
    gl.uniform1f(L.uPrintGrain, s.printGrain ?? 0);
    gl.uniform1f(L.uPrintCell, Math.max(0.6, 0.0003 * longEdge));
    // Crossover direction: zero-mean RGB vector for the hue the shadows lean toward
    const hr = ((s.crossoverHue ?? 220) * Math.PI) / 180;
    gl.uniform1f(L.uCross, s.crossover ?? 0);
    gl.uniform3f(L.uCrossDir, Math.cos(hr), Math.cos(hr - 2.0944), Math.cos(hr - 4.18879));
    // Mottle: about a twentieth of the frame, redrawn per frame unless frozen
    gl.uniform1f(L.uMottle, s.mottle ?? 0);
    gl.uniform1f(L.uMottleCell, Math.max(4, longEdge / 20));
    gl.uniform1f(L.uMottleSeed, s.mottleFreeze ? 3.7 : (s.seed % 97) * 1.37);
    // Halation: layer shares (red next to the base; "colour" moves the green share, so the
    // halo emerges red, orange or amber through the film) and the bounce weights
    const hh = s.halationHue ?? 0.35;
    const hw = s.mono ? [0.6, 0.6, 0.6] : [1, 0.16 + 0.42 * hh, 0.05 + 0.13 * hh];
    gl.uniform3f(L.uHalW, hw[0], hw[1], hw[2]);
    gl.uniform3fv(L.uHalA, HAL_BOUNCES);
    // Diffusion filter family
    gl.uniform1f(L.uDifP, (s.mist ?? 0) * dif.p);
    gl.uniform2f(L.uDifW, dif.wHalo, 1 - dif.wHalo);
    gl.uniform1f(L.uDifMode, dif.absorb ? 1 : 0);
    // Layer interaction (DIR couplers): inhibitor diffuses ~30 um
    gl.uniform1f(L.uDir, s.layerInteraction ?? 0);
    gl.uniform1f(L.uDirR, Math.max(0.6, 0.03 / gs.frameMm * longEdge));
    // Grain from particles: cloud size by gauge (frame-relative), particle count per cloud
    // falls with grain amount, size and push; a pixel smaller than a cloud sees one cloud,
    // a larger pixel averages (cell / pixel)^2 of them
    const push = s.push ?? 0;
    const cellPx = gs.grain * longEdge * (s.grainSize || 1) * (1 + 0.08 * Math.max(0, push));
    gl.uniform1f(L.uGrainPx, Math.max(0.35, cellPx));
    gl.uniform1f(L.uGrainArea, Math.max(1, 1 / (cellPx * cellPx)) / (push > 0 ? 1 + 0.6 * push : 1 + 0.25 * push));
    gl.uniform1f(L.uGrainK, GRAIN_K);
    gl.uniform1f(L.uDmax, 2.6);
    const sd = s.seed % 1000;
    gl.uniform4f(L.uNoiseOff, fract(sd * 0.6180339), fract(sd * 0.7548777), fract(sd * 0.5698403), fract(sd * 0.3247179));
    const fl = s.flicker ?? 0;
    gl.uniform1f(L.uFlick, 1 + fl * 0.3 * (Math.sin(s.seed * 2.3) * 0.5 + Math.sin(s.seed * 5.9 + 1.1) * 0.3 + Math.sin(s.seed * 13.7) * 0.2));
    gl.uniform1f(L.uEdge, s.edgeColor ?? 0);

    // Camera body: lens, filters, sensor, extras
    gl.uniform1f(L.uCornerSoft, s.cornerSoft ?? 0);
    gl.uniform1f(L.uDist, s.distortion ?? 0);
    gl.uniform1f(L.uFalloff, s.lensFalloff ?? 0);
    gl.uniform1f(L.uFlare, s.flare ?? 0);
    gl.uniform1f(L.uMist, s.mist ?? 0);
    gl.uniform1f(L.uGlow, s.glow ?? 0);
    gl.uniform1f(L.uSmear, s.smear ?? 0);
    gl.uniform1f(L.uNoise, s.noise ?? 0);
    gl.uniform1f(L.uFlash, s.flash ?? 0);
    gl.uniform2f(L.uImgPx, outW, outH);
    gl.uniform1f(L.uSplit, s.split ?? -1);
    gl.uniform1f(L.uSplitTan, s.splitTan ?? 0);
    gl.uniform1f(L.uBefore, s.before ?? 0);
    const fr = frameLayout(s.frame ?? "none", outW, outH);
    gl.uniform1f(L.uFrame, fr.kind);
    gl.uniform1f(L.uFrameR, fr.radius);
    gl.uniform4fv(L.uFrameRect, fr.rect);
    gl.uniform4fv(L.uFrameSrc, fr.src);
    this.bindTape(s, outW * fr.rect[2], outH * fr.rect[3]);
    const digits = stampDigits(s.stampDate);
    gl.uniform1f(L.uStamp, s.dateStamp ? 1 : 0);
    gl.uniform1f(L.uStampN, digits.length);
    gl.uniform1fv(L.uStampD, new Float32Array([...digits, ...Array(9).fill(10)].slice(0, 9)));
    gl.uniform1f(L.uStampH, Math.max(9, 0.026 * Math.max(outW * fr.rect[2], outH * fr.rect[3])));
    const corner = s.dateCorner ?? "br";
    gl.uniform2f(L.uStampAt, corner.endsWith("r") ? 1 : 0, corner.startsWith("b") ? 1 : 0);

    gl.uniform1f(L.uDevGamma, d?.gamma ?? 1); gl.uniform1f(L.uDevBlack, d?.black ?? 0);
    gl.uniform1f(L.uDevWhite, d?.white ?? 1); gl.uniform1f(L.uDevSat, d?.sat ?? 1);
    gl.uniform3fv(L.uDevWb, d?.wb ?? [1, 1, 1]);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    if (tile) gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }
}

/**
 * Where the picture sits inside a border (output fractions) and which part of
 * the source shows through, so the picture is cropped, never stretched.
 */
export function frameLayout(kind: "none" | "film" | "print" | "instant", w: number, h: number) {
  const none = { kind: 0, radius: 0, rect: [0, 0, 1, 1] as [number, number, number, number], src: [0, 0, 1, 1] as [number, number, number, number] };
  if (kind === "none") return none;
  const short = Math.min(w, h);
  const m = kind === "film" ? { l: 0.035, r: 0.035, t: 0.035, b: 0.035 } : kind === "print" ? { l: 0.05, r: 0.05, t: 0.05, b: 0.05 } : { l: 0.06, r: 0.06, t: 0.06, b: 0.22 };
  const L = m.l * short, R = m.r * short, T = m.t * short, B = m.b * short;
  const rect: [number, number, number, number] = [L / w, T / h, (w - L - R) / w, (h - T - B) / h];
  const rectAsp = (w - L - R) / (h - T - B), srcAsp = w / h;
  const src: [number, number, number, number] = rectAsp < srcAsp
    ? [(1 - rectAsp / srcAsp) / 2, 0, rectAsp / srcAsp, 1]
    : [0, (1 - srcAsp / rectAsp) / 2, 1, srcAsp / rectAsp];
  return { kind: kind === "film" ? 1 : kind === "print" ? 2 : 3, radius: kind === "film" ? 0.012 * short : kind === "instant" ? 0.004 * short : 0, rect, src };
}

/**
 * The part of the source (pixels, x0 y0 x1 y1, not clamped) that the film pass
 * reads for output pixels tile.x .. x+w, tile.y .. y+h of an outW x outH frame:
 * the tile mapped through the border, crop and lens distortion, grown by the
 * widest neighbourhood the pass samples (lens/emulsion MTF, DIR couplers, corner
 * softness, chroma bleed, chromatic aberration, weave) plus bilinear taps. It
 * mirrors the shader, so a tile rendered from just this part of the source
 * matches the same pixels rendered from the whole source. Grain, noise, leaks,
 * vignette and mottle are computed from full-frame coordinates, and scatter and
 * the skin mask come from FrameGlobals, so they need no apron.
 */
export function tileSourceRect(s: RenderState, imgW: number, imgH: number, outW: number, outH: number, tile: { x: number; y: number; w: number; h: number }): [number, number, number, number] {
  const gs = GAUGE_SCALE[(s.gauge ?? "35") as Gauge] ?? GAUGE_SCALE["35"];
  const c = s.crop;
  const longEdge = Math.max(imgW * c[2], imgH * c[3]);
  const fr = frameLayout(s.frame ?? "none", outW, outH);
  const dist = s.distortion ?? 0;
  const asp = outW / Math.max(outH, 1), rc = (asp * asp + 1) / 4, k = dist * 0.14;
  const o = s.orient, oc = Math.cos(o?.[0] ?? 0), os = Math.sin(o?.[0] ?? 0), oz = o ? orientZoom(o[0], imgW * c[2], imgH * c[3]) : 1;
  const map = (ox: number, oy: number): [number, number] => {
    const qx = ox / outW, qy = oy / outH;
    let ux = c[0] + qx * c[2], uy = c[1] + qy * c[3];
    if (fr.kind > 0) {
      const Qx = Math.min(1, Math.max(0, (qx - fr.rect[0]) / fr.rect[2])), Qy = Math.min(1, Math.max(0, (qy - fr.rect[1]) / fr.rect[3]));
      ux = c[0] + (fr.src[0] + Qx * fr.src[2]) * c[2]; uy = c[1] + (fr.src[1] + Qy * fr.src[3]) * c[3];
    }
    if (o) { // mirrors the shader's straighten/flip
      const cx = c[0] + c[2] / 2, cy = c[1] + c[3] / 2;
      const dx = ((ux - cx) / c[2]) * outW * o[1], dy = ((uy - cy) / c[3]) * outH * o[2];
      const rx = (oc * dx - os * dy) / oz, ry = (os * dx + oc * dy) / oz;
      ux = cx + (rx / outW) * c[2]; uy = cy + (ry / outH) * c[3];
    }
    if (dist > 0) {
      const cx = c[0] + c[2] / 2, cy = c[1] + c[3] / 2;
      const dx = (ux - cx) / c[2], dy = (uy - cy) / c[3];
      const r2 = (dx * asp) ** 2 + dy * dy;
      const f = (1 + k * r2 / rc) / (1 + k);
      ux = cx + dx * c[2] * f; uy = cy + dy * c[3] * f;
    }
    return [ux * imgW, uy * imgH];
  };
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  const N = 16;
  for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) {
    const [x, y] = map(tile.x + tile.w * i / N, tile.y + tile.h * j / N);
    x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
  }
  // Neighbourhood radius, in source pixels, the widest of the pass's local filters
  const soft = s.softness ?? 0, filmOn = s.grain > 0 ? 1 : 0;
  const softR = soft > 0 ? (0.35 + 0.9 * soft) * 0.0011 : 0;
  const mtfR = Math.max(0.5, Math.max(softR, gs.mtf * filmOn) * longEdge);
  const dirR = (s.layerInteraction ?? 0) > 0 ? Math.max(0.6, 0.03 / gs.frameMm * longEdge) : 0;
  const corner = (s.cornerSoft ?? 0) * 0.0065 * longEdge;
  const bleed = (s.chromaBleed ?? 0) * 0.006 * longEdge;
  const R = Math.max(2 * mtfR, 2 * dirR, corner, bleed) * (1 + 2 * k) + 2;
  // Chromatic aberration moves red and blue by up to k * (half the crop's diagonal); weave by its amplitude
  const aber = (s.aberration ?? 0) * 0.0025 * 0.75 * longEdge;
  const weave = (s.weave ?? 0) * 0.0009 * longEdge;
  const tape = (s.tape ?? 0) * TAPE_REACH * imgW * c[2];
  const m = R + aber + weave + tape + 2;
  return [Math.floor(x0 - m), Math.floor(y0 - m), Math.ceil(x1 + m), Math.ceil(y1 + m)];
}

/** The date stamp's characters: '24 11 03 style (10 = space, 11 = apostrophe). */
export function stampDigits(date?: string): number[] {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(date ?? "");
  const d = m ? { y: m[1], mo: m[2], da: m[3] } : (() => { const t = new Date(); return { y: String(t.getFullYear()), mo: String(t.getMonth() + 1).padStart(2, "0"), da: String(t.getDate()).padStart(2, "0") }; })();
  const out = [11, +d.y[2], +d.y[3], 10, +d.mo[0], +d.mo[1], 10, +d.da[0], +d.da[1]];
  return out;
}

/** Centered crop rectangle (UV space) for an output aspect ratio. */
export function cropFor(ratio: number | null, w: number, h: number): [number, number, number, number] {
  if (!ratio) return [0, 0, 1, 1];
  const src = w / h;
  if (src > ratio) { const cw = ratio / src; return [(1 - cw) / 2, 0, cw, 1]; }
  const ch = src / ratio; return [0, (1 - ch) / 2, 1, ch];
}

/** float32 bits to float16 bits (truncating, as before; out-of-range values clamp to 0 or infinity). */
function halfBits(u: number): number {
  const sign = (u >> 16) & 0x8000, exp = ((u >> 23) & 0xff) - 112, mant = u & 0x7fffff;
  if (exp <= 0) return sign;
  if (exp >= 31) return sign | 0x7c00;
  return sign | (exp << 10) | (mant >> 13);
}

const fract = (x: number) => x - Math.floor(x);

/**
 * Halation first-bounce radius as a fraction of the frame's long edge. The halo's
 * size is set by the base (~0.1-0.5 mm to the reflecting back surface and back), a
 * physical length, so it is a bigger share of a 16mm or 8mm frame than of 35mm or 65mm.
 */
export function halationSigma(gauge: Gauge, radius: number): number {
  const gs = GAUGE_SCALE[gauge] ?? GAUGE_SCALE["35"];
  return (0.1 + 0.4 * radius) / gs.frameMm;
}

/** Bounce weights a_k (k = 1..3): each bounce keeps ~45% of the last (base/emulsion reflectance), normalised. */
export const HAL_BOUNCES: [number, number, number] = (() => {
  const r = 0.45, a = [1, r, r * r], t = a[0] + a[1] + a[2];
  return a.map(x => x / t) as [number, number, number];
})();

/**
 * Stray light entering from the base side meets the red-sensitive layer first,
 * then the green; the blue layer sits behind the yellow filter, which absorbs the
 * blue light that would expose it. Relative exposure each layer receives.
 */
export const LEAK_LAYERS: [number, number, number] = [1, 0.22, 0.06];

/**
 * Leak exposure at the core, source-linear (1 = source white, 0.18 = grey card): the
 * slider spans 10 stops, from a faint red-layer fog (0.1) to over five stops above white (1),
 * where only the headroom LUT can show it (the film's shoulder).
 * A back-door gap spreads its light wider, so its core is weaker.
 */
export function leakExposure(leak: number, kind: number): number {
  if (!(leak > 0)) return 0;
  const e = 0.18 * Math.pow(2, -2.5 + 10 * leak) * Math.min(1, leak / 0.04);
  return kind === 0 ? e * 0.45 : e;
}

/**
 * Diffusion filter families (generic names). halo / bloom: Gaussian widths as a
 * fraction of the long edge (scaled by spread); wHalo: share of the deflected light
 * in the halo (the rest blooms wide); p: deflected fraction at full strength;
 * absorb: dark particles absorb the veil, so only light spilling into darker
 * surroundings shows (shadows stay black).
 */
export const DIFFUSION: Record<string, { halo: number; bloom: number; wHalo: number; p: number; absorb: boolean }> = {
  mist: { halo: 0.012, bloom: 0.06, wHalo: 0.45, p: 0.3, absorb: false },
  black: { halo: 0.014, bloom: 0.042, wHalo: 0.7, p: 0.16, absorb: true },
  glimmer: { halo: 0.0035, bloom: 0.014, wHalo: 0.8, p: 0.22, absorb: false },
  bloom: { halo: 0.02, bloom: 0.07, wHalo: 0.3, p: 0.35, absorb: false },
};

/**
 * The grain enters as exposure, so a contrasty look prints it stronger, as a hard
 * print would. Normalised by the look's mid-grey contrast (log display / log
 * exposure, from the LUT's neutral axis, one stop either side of grey) against a
 * typical film look's 1.2, so Amount means about the same on every look while the
 * tone distribution still follows the look's curve. Clamped to 0.5..1.5.
 */
function grainNormFor(data: Float32Array, size: number): number {
  const at = (lin: number) => {
    const e = lin <= 0.0031308 ? 12.92 * lin : 1.055 * Math.pow(lin, 1 / 2.4) - 0.055;
    const x = e * (size - 1), i = Math.min(size - 2, Math.floor(x)), f = x - i;
    const y = (k: number) => { const o = (k * size * size + k * size + k) * 3; return 0.2126 * data[o] + 0.7152 * data[o + 1] + 0.0722 * data[o + 2]; };
    const v = y(i) * (1 - f) + y(i + 1) * f;
    return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  };
  const g = Math.log(Math.max(at(0.36), 1e-4) / Math.max(at(0.09), 1e-4)) / Math.log(4);
  if (!(g > 0.05)) return 1;
  return Math.min(1.5, Math.max(0.5, 1.2 / g));
}

/** Grain calibration: density RMS per unit amount at p(1-p) = 1, one particle cloud per pixel. */
export const GRAIN_K = 0.047;

/**
 * Tileable dye-cloud noise: Gaussian white noise (seeded, so every device draws the
 * same grain) blurred circularly by one cloud (sigma 1 texel), each channel scaled
 * to unit variance and stored as z / 4 around mid-grey. Four independent fields:
 * red, green and blue layers and a shared one.
 */
function makeNoiseTexture(gl: WebGL2RenderingContext): WebGLTexture {
  const N = 512, n = N * N;
  let st = 0x9e3779b9;
  const rnd = () => { st ^= st << 13; st ^= st >>> 17; st ^= st << 5; return ((st >>> 0) + 0.5) / 4294967296; };
  const k = [-3, -2, -1, 0, 1, 2, 3].map(x => Math.exp(-0.5 * x * x));
  const ks = k.reduce((a, b) => a + b, 0);
  const out = new Uint8Array(n * 4);
  const a = new Float32Array(n), b = new Float32Array(n);
  for (let ch = 0; ch < 4; ch++) {
    for (let i = 0; i < n; i += 2) {
      const r = Math.sqrt(-2 * Math.log(rnd())), t = 2 * Math.PI * rnd();
      a[i] = r * Math.cos(t); a[i + 1] = r * Math.sin(t);
    }
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      let v = 0; for (let j = 0; j < 7; j++) v += k[j] * a[y * N + ((x + j - 3 + N) & (N - 1))]; b[y * N + x] = v / ks;
    }
    let ss = 0;
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      let v = 0; for (let j = 0; j < 7; j++) v += k[j] * b[(((y + j - 3 + N) & (N - 1)) * N) + x]; a[y * N + x] = v / ks; ss += (v / ks) ** 2;
    }
    const sdv = Math.sqrt(ss / n);
    for (let i = 0; i < n; i++) out[i * 4 + ch] = Math.max(0, Math.min(255, Math.round(127.5 + 127.5 * (a[i] / sdv) / 4)));
  }
  const tex = gl.createTexture()!;
  gl.activeTexture(gl.TEXTURE11); gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, N, N, 0, gl.RGBA, gl.UNSIGNED_BYTE, out);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
  return tex;
}
