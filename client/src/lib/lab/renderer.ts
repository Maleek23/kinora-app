/**
 * WebGL2 renderer for Kinora: the film pass, stage by stage, in the order it
 * happens to real film.
 *
 *   capture   lateral chromatic aberration, gate weave, vignette (lens)
 *   emulsion  bloom (veiling glare), halation (light bouncing back off the
 *             base, red-orange), irradiation (scatter inside the emulsion),
 *             resolution falloff (MTF) and acutance (edge contrast from
 *             development) — all in linear light, before the look
 *   look      negative + print: the baked 3D LUT
 *   skin      protect / auto balance inside a skin mask read from the source
 *             before the look (see skin.ts)
 *   print     base fog, light leak (glow or edge burn)
 *   grain     multiplied in density, per dye layer, sized by gauge
 *   display   device emulation
 *
 * Halation and bloom come from small blurred copies of the frame (separable
 * Gaussian passes at reduced resolution), so wide scatter stays cheap. Every
 * size is a fraction of the frame, so previews and full-resolution exports
 * match. The same pass renders photo and video exports and the camera view.
 */

import type { DeviceProfile } from "./pipeline";
import { GAUGE_SCALE, type Gauge, type TextureState } from "./texture";
import { MASK_GAIN, SKIN_GLSL, type SkinRender } from "./skincore";

const VERT = `#version 300 es
in vec2 aPos;
out vec2 vUv;
uniform vec4 uCrop; // x, y, w, h of the source in UV space
void main() {
  vec2 uv = aPos * 0.5 + 0.5;
  vUv = uCrop.xy + vec2(uv.x, 1.0 - uv.y) * uCrop.zw;
  gl_Position = vec4(aPos, 0.0, 1.0);
}`;

// Full-frame quad for offscreen passes (no crop, no flip)
const VERT_FS = `#version 300 es
in vec2 aPos;
out vec2 vUv;
void main() { vUv = aPos * 0.5 + 0.5; gl_Position = vec4(aPos, 0.0, 1.0); }`;

const COMMON = `
float luma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
vec3 toLin(vec3 c) { return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(0.04045, c)); }
vec3 toSrgb(vec3 c) { c = max(c, 0.0); return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }
`;

/** Downsample the source into a scatter source: highlights for halation, the whole frame for bloom. */
const FRAG_SRC = `#version 300 es
precision highp float;
in vec2 vUv; out vec4 outColor;
uniform sampler2D uImage;
uniform vec2 uStep;   // source texel * downsample factor / 2
uniform float uMode;  // 0 = halation (highlights only), 1 = bloom (all light), 2 = mist (soft highlights), 3 = smear (blown only)
${COMMON}
void main() {
  vec3 a = texture(uImage, vUv + vec2(-uStep.x, -uStep.y)).rgb;
  vec3 b = texture(uImage, vUv + vec2( uStep.x, -uStep.y)).rgb;
  vec3 c = texture(uImage, vUv + vec2(-uStep.x,  uStep.y)).rgb;
  vec3 d = texture(uImage, vUv + vec2( uStep.x,  uStep.y)).rgb;
  vec3 lin = (toLin(a) + toLin(b) + toLin(c) + toLin(d)) * 0.25;
  float l = luma(lin);
  if (uMode < 0.5) {
    // Only light strong enough to reach the base and bounce back
    lin *= smoothstep(0.42, 0.95, l);
  } else if (uMode > 2.5) {
    // A digital sensor only streaks where it's fully blown
    lin = vec3(smoothstep(0.82, 0.99, l));
  } else if (uMode > 1.5) {
    // A mist filter is lit up by the brightest things: lights, glare, near-white
    lin *= smoothstep(0.45, 1.1, l);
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
${SKIN_GLSL}
void main() {
  float m = 0.0;
  for (int i = 0; i < 4; i++) {
    vec2 o = vec2(i == 0 || i == 2 ? -uStep.x : uStep.x, i < 2 ? -uStep.y : uStep.y);
    m += skinLik(skOklab(srcLut(texture(uImage, vUv + o).rgb)), uSkinRange);
  }
  outColor = vec4(vec3(m * 0.25), 1.0);
}`;

const FRAG = `#version 300 es
precision highp float;
precision highp sampler3D;
in vec2 vUv;
out vec4 outColor;
uniform sampler2D uImage;
uniform sampler2D uHalTex, uHalTexN, uBloomTex;
uniform sampler3D uLut;
uniform float uLutSize;
uniform vec2 uTexel;      // 1 / source size
uniform vec4 uCrop;       // visible part of the source, so frame-relative effects follow the output frame
uniform float uLongEdge;  // long edge of the visible source, in source pixels
uniform float uSeed;
uniform float uGrain, uGrainCell, uMono;
uniform float uHalation, uBloom, uIrr, uMtfR, uMtfMix, uAcut, uAber, uBleed, uFog, uLeak;
uniform vec2 uWeave, uLeakPos;
uniform float uBurn, uBurnEdge, uBurnSize, uBurnPos, uBurnT;
uniform float uGrainType, uClump, uPrintGrain, uPrintCell, uCross, uMottle, uMottleSeed, uMottleCell, uFlick, uEdge;
uniform vec3 uZone, uCrossDir, uHalTint;
uniform float uVignette;
uniform sampler2D uMistTex, uGlowTex, uSmearTex;
uniform float uCornerSoft, uDist, uFalloff, uFlare, uMist, uGlow, uSmear, uNoise, uFlash;
uniform float uFrame, uFrameR; uniform vec4 uFrameRect, uFrameSrc; uniform vec2 uImgPx;
uniform float uStamp, uStampN, uStampH; uniform float uStampD[9]; uniform vec2 uStampAt;
uniform float uSplit, uSplitTan, uBefore; // before/after: x < split shows the untouched source (split < 0: off); uBefore crossfades the whole frame to it
uniform float uDevGamma, uDevBlack, uDevWhite, uDevSat;
uniform vec3 uDevWb;
uniform sampler3D uSrcLut; uniform sampler2D uSkinTex;
uniform float uSrcLutSize, uSkin, uSkinProtect, uSkinBal, uSkinRange, uSkinShow;
${COMMON}
${SKIN_GLSL}

vec3 lut(vec3 c) {
  vec3 coord = clamp(c, 0.0, 1.0) * ((uLutSize - 1.0) / uLutSize) + 0.5 / uLutSize;
  return texture(uLut, coord).rgb;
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

// End-of-roll edge burn: light reached the film from one edge. The exposure is
// strongest at the edge and runs out in ragged, flame-like fingers; weak exposure
// prints red, then orange and yellow, and the edge itself burns out to a creamy
// white. The shape is fixed for a shot (no per-frame seed), drifting slowly in
// video only when asked to. Returns the leak colour (display) and its cover.
vec4 edgeBurn(vec2 Q, vec2 sz) {
  float sh = min(sz.x, sz.y);
  vec2 pp = Q * sz;
  float e = uBurnEdge;
  // u: along the edge, v: depth from the edge, both in short-edge units
  float v = e < 0.5 ? sz.y - pp.y : e < 1.5 ? pp.y : e < 2.5 ? pp.x : sz.x - pp.x;
  float u = e < 1.5 ? pp.x : pp.y;
  float len = e < 1.5 ? sz.x : sz.y;
  v /= sh; float un = u / len; u /= sh;
  float t = uBurnT;
  // Reach: deepest around the chosen position, a slow wobble along the edge
  float reach = (0.05 + 0.25 * uBurnSize) * (0.78 + 0.4 * exp(-pow((un - uBurnPos) / 0.42, 2.0)));
  reach *= 0.85 + 0.3 * fbm(vec2(u * 2.0 + t * 0.15, 3.7));
  if (v > reach * 1.6) return vec4(0.0);
  // Ragged front: fine feathery streaks pointing into the frame, over a gentler mid-scale wander
  float nf = fbm(vec2(u * 75.0 + t * 0.6, v * 36.0 - t * 0.4));
  float nm = fbm(vec2(u * 16.0 - t * 0.2, v * 5.0 + 11.3));
  float x = v / reach - 0.42 * (nf - 0.5) * smoothstep(0.3, 0.9, v / reach) - 0.22 * (nm - 0.5);
  float I = clamp(1.08 - x, 0.0, 1.1);
  if (I <= 0.0) return vec4(0.0);
  // Weak exposure prints a narrow band of red, then a short run through orange and
  // yellow; most of the burnt edge is a creamy white
  vec3 col = mix(vec3(0.6, 0.04, 0.03), vec3(0.93, 0.1, 0.07), smoothstep(0.0, 0.14, I));
  col = mix(col, vec3(1.0, 0.38, 0.1), smoothstep(0.22, 0.34, I));
  col = mix(col, vec3(1.0, 0.8, 0.3), smoothstep(0.32, 0.46, I));
  col = mix(col, vec3(1.0, 0.93, 0.62), smoothstep(0.48, 0.64, I));
  col = mix(col, vec3(1.0, 0.965, 0.86), smoothstep(0.62, 0.85, I));
  // Pale wisps ride ahead of the red where the exposure feathers out
  col = mix(col, vec3(1.0, 0.9, 0.78), smoothstep(0.6, 0.78, nf) * (1.0 - smoothstep(0.15, 0.35, I)) * 0.7);
  return vec4(col, smoothstep(0.0, 0.4, I));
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

vec3 sampleSrc(vec2 uv) {
  uv = distortUv(uv);
  // Lateral chromatic aberration: red slightly larger, blue slightly smaller toward the corners
  if (uAber > 0.0) {
    vec2 c = uCrop.xy + uCrop.zw * 0.5;
    vec2 d = uv - c;
    float k = uAber * 0.0025;
    return vec3(texture(uImage, c + d * (1.0 + k)).r, texture(uImage, uv).g, texture(uImage, c + d * (1.0 - k)).b);
  }
  return texture(uImage, uv).rgb;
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
  vec2 uv = U + uWeave;
  vec3 srcLin = toLin(sampleSrc(uv));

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
  // Diffusion filters: mist lets bright things bleed into nearby darks (detail stays sharp);
  // soft glow is broader and lowers contrast in the highlights. Both neutral, unlike halation.
  if (uMist > 0.0) {
    // Only where the surroundings are darker than the glow: lights bleed into shadow,
    // bright areas keep their contrast, so a daylight frame isn't fogged over
    vec3 m = texture(uMistTex, U).rgb;
    srcLin += max(m * 1.6 - srcLin, 0.0) * uMist * 0.8;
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
  if (uHalation > 0.0) {
    // Red reaches the base first and spreads widest; green and blue stay tighter
    float hw = luma(texture(uHalTex, U).rgb), hn = luma(texture(uHalTexN, U).rgb);
    // Spill shows where light lands on darker surroundings; bright areas stay as they are
    float spill = 1.0 - 0.8 * smoothstep(0.35, 0.9, luma(srcLin));
    srcLin += vec3(hw * uHalTint.r, hn * uHalTint.g, hn * uHalTint.b) * uHalation * 2.6 * spill * uFlick;
  }

  vec3 c = lut(toSrgb(srcLin));

  // Skin: inside the mask (read from the source before the look), keep the look's
  // lightness and bring back part of the source skin colour; auto balance turns
  // what's left toward the skin line. Everything outside the mask is untouched.
  float skinM = 0.0;
  if (uSkin > 0.5) {
    vec3 st = skOklab(srcLut(toSrgb(srcLin)));
    float lik = skinLik(st, uSkinRange);
    skinM = clamp(texture(uSkinTex, U).r * ${MASK_GAIN.toFixed(2)}, 0.0, 1.0) * skSmooth(0.03, 0.3, lik);
    if (skinM > 0.0 && (uSkinProtect > 0.0 || uSkinBal != 0.0)) {
      vec3 lk = skOklab(c);
      float Cl = length(lk.yz), Cs = length(st.yz);
      vec2 tgt = Cs > 1e-5 ? st.yz * (min(Cs, 1.5 * Cl) / Cs) : vec2(0.0);
      vec2 ab = mix(lk.yz, tgt, uSkinProtect * skinM);
      float t = radians(uSkinBal * skinM), co = cos(t), si = sin(t);
      ab = vec2(ab.x * co - ab.y * si, ab.x * si + ab.y * co);
      c = skFromOklab(vec3(lk.x, ab));
    }
  }

  // Print: base fog lifts the blacks with a warm cast; a light leak washes in from one edge
  vec3 cl = toLin(c);
  if (uFog > 0.0) cl += uFog * 0.03 * vec3(1.0, 0.82, 0.62) * (1.0 - cl);
  if (uLeak > 0.0) {
    float d = length((Q - uLeakPos) * vec2(1.0, 1.3));
    float w = exp(-d * d * 3.5);
    cl = 1.0 - (1.0 - cl) * (1.0 - uLeak * 0.55 * uFlick * w * vec3(1.0, 0.45, 0.12)); // screen
  }
  if (uBurn > 0.0) {
    vec4 b = edgeBurn(Q, uImgPx * uFrameRect.zw);
    if (b.a > 0.0) cl = 1.0 - (1.0 - cl) * (1.0 - toLin(b.rgb) * min(1.0, b.a * uBurn * 1.25 * uFlick)); // screen
  }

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
  if (uGrain > 0.0) {
    float l = luma(cl);
    float zs = 1.0 - smoothstep(0.08, 0.35, l), zh = smoothstep(0.5, 0.85, l);
    float zone = zs * uZone.x + max(0.0, 1.0 - zs - zh) * uZone.y + zh * uZone.z;
    if (uGrainType > 0.5) {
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
    } else {
      vec3 D = -log(max(cl, vec3(1e-3))) / log(10.0);
      // Per layer: blue-sensitive layer has the largest crystals, red the smallest; layers mostly move together
      float g0 = grainField(px, uGrainCell * 1.0, 1.0);
      float gr = grainField(px, uGrainCell * 0.9, 2.0);
      float gg = grainField(px, uGrainCell * 1.0, 3.0);
      float gb = grainField(px, uGrainCell * 1.35, 4.0);
      float coarse = grainField(px, uGrainCell * 1.8, 5.0);
      vec3 n = uMono > 0.5 ? vec3(gg) : 0.9 * vec3(g0) + 0.38 * vec3(gr, gg, gb);
      vec3 dense = smoothstep(0.4, 2.0, D);
      n = mix(n, 0.6 * n + 0.8 * vec3(coarse), dense * 0.5);
      vec3 sigma = uGrain * 0.1 * zone * sqrt(D + 0.06);
      // E[10^-x] = exp((ln10*sigma)^2/2): compensate so the average brightness stays put
      D += sigma * n + 0.5 * 2.302585 * sigma * sigma;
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
    if (b > 0.0) c = mix(c, clamp(texture(uImage, U).rgb, 0.0, 1.0), b);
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
}

type Target = { fb: WebGLFramebuffer; tex: WebGLTexture; w: number; h: number };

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
  private imgW = 1; private imgH = 1;
  private loc: Record<string, WebGLUniformLocation | null> = {};
  private locSrc: Record<string, WebGLUniformLocation | null> = {};
  private locBlur: Record<string, WebGLUniformLocation | null> = {};
  private targets = new Map<string, Target>();
  private floatTargets: boolean;
  private black: WebGLTexture;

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
    this.progSrc = link(VERT_FS, FRAG_SRC);
    this.progBlur = link(VERT_FS, FRAG_BLUR);
    this.progSkin = link(VERT_FS, FRAG_SKIN);
    const names = ["uImage", "uHalTex", "uHalTexN", "uBloomTex", "uGrainType", "uClump", "uPrintGrain", "uPrintCell", "uCross", "uMottle", "uMottleSeed", "uMottleCell", "uFlick", "uEdge", "uZone", "uCrossDir", "uHalTint", "uLut", "uLutSize", "uTexel", "uCrop", "uLongEdge", "uSeed", "uGrain", "uGrainCell", "uMono",
      "uHalation", "uBloom", "uIrr", "uMtfR", "uMtfMix", "uAcut", "uAber", "uBleed", "uFog", "uLeak", "uWeave", "uLeakPos", "uVignette",
      "uBurn", "uBurnEdge", "uBurnSize", "uBurnPos", "uBurnT",
      "uDevGamma", "uDevBlack", "uDevWhite", "uDevSat", "uDevWb",
      "uMistTex", "uGlowTex", "uSmearTex", "uCornerSoft", "uDist", "uFalloff", "uFlare", "uMist", "uGlow", "uSmear", "uNoise", "uFlash",
      "uFrame", "uFrameR", "uFrameRect", "uFrameSrc", "uImgPx", "uStamp", "uStampN", "uStampH", "uStampD", "uStampAt", "uSplit", "uSplitTan", "uBefore",
      "uSrcLut", "uSkinTex", "uSrcLutSize", "uSkin", "uSkinProtect", "uSkinBal", "uSkinRange", "uSkinShow"];
    for (const n of names) this.loc[n] = gl.getUniformLocation(this.prog, n);
    for (const n of ["uImage", "uStep", "uMode"]) this.locSrc[n] = gl.getUniformLocation(this.progSrc, n);
    for (const n of ["uTex", "uDir", "uSigma"]) this.locBlur[n] = gl.getUniformLocation(this.progBlur, n);
    for (const n of ["uImage", "uSrcLut", "uSrcLutSize", "uSkinRange", "uStep"]) this.locSkin[n] = gl.getUniformLocation(this.progSkin, n);

    const buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

    this.imgTex = gl.createTexture()!;
    this.lutTex = gl.createTexture()!;
    this.black = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, this.black);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0, 255]));
    // The source LUT sampler always needs a 3D texture bound, even with skin off
    this.srcLutTex = gl.createTexture()!;
    this.upload3d(this.srcLutTex, 8, new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0, 1, 1, 0, 0, 0, 1, 1, 0, 1, 0, 1, 1, 1, 1, 1]), 2);
  }

  private upload3d(tex: WebGLTexture, unit: number, data: Float32Array, size: number) {
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_3D, tex);
    // Half floats keep the LUT filterable on every WebGL2 device (float32 linear filtering is optional)
    const half = new Uint16Array(data.length);
    for (let i = 0; i < data.length; i++) half[i] = toHalf(data[i]);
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
    const factor = fast ? 8 : 4;
    const w = Math.max(8, Math.round(this.imgW / factor)), h = Math.max(8, Math.round(this.imgH / factor));
    const a = this.target("skinA", w, h), b = this.target("skinB", w, h);
    gl.useProgram(this.progSkin);
    gl.bindFramebuffer(gl.FRAMEBUFFER, a.fb); gl.viewport(0, 0, w, h);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.imgTex);
    gl.activeTexture(gl.TEXTURE8); gl.bindTexture(gl.TEXTURE_3D, this.srcLutTex);
    gl.uniform1i(this.locSkin.uImage, 0); gl.uniform1i(this.locSkin.uSrcLut, 8);
    gl.uniform1f(this.locSkin.uSrcLutSize, this.srcLutSize);
    gl.uniform1f(this.locSkin.uSkinRange, sk.range);
    gl.uniform2f(this.locSkin.uStep, factor * 0.25 / this.imgW, factor * 0.25 / this.imgH);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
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
  }

  setLut(data: Float32Array, size: number) {
    this.lutSize = size;
    this.upload3d(this.lutTex, 1, data, size);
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

  /** Blurred scatter source: downsample (highlights or whole frame) then a separable Gaussian. */
  private scatter(kind: "hal" | "halN" | "bloom" | "mist" | "glow" | "smear", factor: number, sigmaFrac: number): WebGLTexture {
    const gl = this.gl;
    const w = Math.max(8, Math.round(this.imgW / factor)), h = Math.max(8, Math.round(this.imgH / factor));
    const a = this.target(kind + "A", w, h), b = this.target(kind + "B", w, h);
    // Downsample
    gl.useProgram(this.progSrc);
    gl.bindFramebuffer(gl.FRAMEBUFFER, a.fb); gl.viewport(0, 0, w, h);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.imgTex);
    gl.uniform1i(this.locSrc.uImage, 0);
    gl.uniform2f(this.locSrc.uStep, factor * 0.25 / this.imgW, factor * 0.25 / this.imgH);
    gl.uniform1f(this.locSrc.uMode, kind === "bloom" || kind === "glow" ? 1 : kind === "mist" ? 2 : kind === "smear" ? 3 : 0);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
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
    gl.uniform1f(this.locBlur.uSigma, sigmaPx / stepPx);
    gl.bindFramebuffer(gl.FRAMEBUFFER, b.fb);
    gl.bindTexture(gl.TEXTURE_2D, a.tex);
    gl.uniform2f(this.locBlur.uDir, stepPx / w, 0);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.bindFramebuffer(gl.FRAMEBUFFER, a.fb);
    gl.bindTexture(gl.TEXTURE_2D, b.tex);
    gl.uniform2f(this.locBlur.uDir, 0, stepPx / h);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return a.tex;
  }

  render(s: RenderState, outW: number, outH: number) {
    const gl = this.gl, L = this.loc, d = s.device;
    const gauge = (s.gauge ?? "35") as Gauge;
    const gs = GAUGE_SCALE[gauge] ?? GAUGE_SCALE["35"];
    const visW = this.imgW * s.crop[2], visH = this.imgH * s.crop[3];
    const longEdge = Math.max(visW, visH);

    // Scatter sources (only when used)
    let halTex = this.black, halTexN = this.black, bloomTex = this.black;
    if (s.halation > 0) {
      halTex = this.scatter("hal", s.fast ? 8 : 4, 0.004 + 0.016 * s.halationRadius);
      halTexN = this.scatter("halN", s.fast ? 8 : 4, (0.004 + 0.016 * s.halationRadius) * 0.45);
    }
    if ((s.bloom ?? 0) > 0 || (s.flare ?? 0) > 0) bloomTex = this.scatter("bloom", s.fast ? 32 : 16, 0.05);
    let mistTex = this.black, glowTex = this.black, smearTex = this.black;
    if ((s.mist ?? 0) > 0) mistTex = this.scatter("mist", s.fast ? 8 : 4, 0.004 + 0.02 * (s.mistSpread ?? 0.5));
    if ((s.glow ?? 0) > 0) glowTex = this.scatter("glow", s.fast ? 16 : 8, 0.022);
    if ((s.smear ?? 0) > 0) smearTex = this.scatter("smear", s.fast ? 8 : 4, 0.22);
    const sk = s.skin;
    let skinTex = this.black;
    if (sk) { this.setSrcLut(sk.lut, sk.lutSize); skinTex = this.skinMask(sk, !!s.fast); }

    if (this.canvas.width !== outW || this.canvas.height !== outH) { this.canvas.width = outW; this.canvas.height = outH; }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, outW, outH);
    gl.useProgram(this.prog);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.imgTex);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_3D, this.lutTex);
    gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, halTex);
    gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, bloomTex);
    gl.activeTexture(gl.TEXTURE4); gl.bindTexture(gl.TEXTURE_2D, halTexN);
    gl.activeTexture(gl.TEXTURE5); gl.bindTexture(gl.TEXTURE_2D, mistTex);
    gl.activeTexture(gl.TEXTURE6); gl.bindTexture(gl.TEXTURE_2D, glowTex);
    gl.activeTexture(gl.TEXTURE7); gl.bindTexture(gl.TEXTURE_2D, smearTex);
    gl.activeTexture(gl.TEXTURE8); gl.bindTexture(gl.TEXTURE_3D, this.srcLutTex);
    gl.activeTexture(gl.TEXTURE9); gl.bindTexture(gl.TEXTURE_2D, skinTex);
    gl.uniform1i(L.uSrcLut, 8); gl.uniform1i(L.uSkinTex, 9);
    gl.uniform1f(L.uSrcLutSize, this.srcLutSize);
    gl.uniform1f(L.uSkin, sk ? 1 : 0);
    gl.uniform1f(L.uSkinProtect, sk?.protect ?? 0);
    gl.uniform1f(L.uSkinBal, sk?.balance ?? 0);
    gl.uniform1f(L.uSkinRange, sk?.range ?? 0.5);
    gl.uniform1f(L.uSkinShow, sk?.show ? 1 : 0);
    gl.uniform1i(L.uImage, 0); gl.uniform1i(L.uLut, 1); gl.uniform1i(L.uHalTex, 2); gl.uniform1i(L.uBloomTex, 3); gl.uniform1i(L.uHalTexN, 4);
    gl.uniform1i(L.uMistTex, 5); gl.uniform1i(L.uGlowTex, 6); gl.uniform1i(L.uSmearTex, 7);
    gl.uniform1f(L.uLutSize, this.lutSize);
    gl.uniform2f(L.uTexel, 1 / this.imgW, 1 / this.imgH);
    gl.uniform4fv(L.uCrop, s.crop);
    gl.uniform1f(L.uLongEdge, longEdge);
    gl.uniform1f(L.uSeed, s.seed % 1000);

    // Grain: particle size from gauge (frame-relative) times the user's fine-tune
    gl.uniform1f(L.uGrain, s.grain);
    gl.uniform1f(L.uGrainCell, Math.max(0.6, gs.grain * longEdge * (s.grainSize || 1)));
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
    const burn = s.leakType === "burn";
    gl.uniform1f(L.uLeak, burn ? 0 : s.leak ?? 0);
    gl.uniform1f(L.uBurn, burn ? s.leak ?? 0 : 0);
    const edge = ["bottom", "top", "left", "right"].indexOf(s.leakEdge ?? "bottom");
    gl.uniform1f(L.uBurnEdge, Math.max(0, edge));
    gl.uniform1f(L.uBurnSize, s.leakSize ?? 0.4);
    gl.uniform1f(L.uBurnPos, s.leakPos ?? 0.35);
    // Drift: a slow phase from the frame clock (photos pass no drift, so their burn never moves)
    gl.uniform1f(L.uBurnT, (s.leakDrift ?? 0) * s.seed * 0.004);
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
    // Halation colour: red to amber; flicker varies glow and leaks from frame to frame (video)
    const hh = s.halationHue ?? 0.35;
    gl.uniform3f(L.uHalTint, 1, 0.16 + 0.42 * hh, 0.05 + 0.13 * hh);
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

function toHalf(v: number): number {
  const f = new Float32Array([v]), u = new Uint32Array(f.buffer)[0];
  const sign = (u >> 16) & 0x8000, exp = ((u >> 23) & 0xff) - 112, mant = u & 0x7fffff;
  if (exp <= 0) return sign;
  if (exp >= 31) return sign | 0x7c00;
  return sign | (exp << 10) | (mant >> 13);
}
