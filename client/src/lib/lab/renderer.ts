/**
 * WebGL2 renderer for Kinora Lab: source image -> softness -> vignette ->
 * baked 3D LUT -> halation -> grain -> device emulation. The same pass renders the full-resolution photo
 * export (with device emulation switched off).
 */

import type { DeviceProfile } from "./pipeline";

const VERT = `#version 300 es
in vec2 aPos;
out vec2 vUv;
uniform vec4 uCrop; // x, y, w, h of the source in UV space
void main() {
  vec2 uv = aPos * 0.5 + 0.5;
  vUv = uCrop.xy + vec2(uv.x, 1.0 - uv.y) * uCrop.zw;
  gl_Position = vec4(aPos, 0.0, 1.0);
}`;

const FRAG = `#version 300 es
precision highp float;
precision highp sampler3D;
in vec2 vUv;
out vec4 outColor;
uniform sampler2D uImage;
uniform sampler3D uLut;
uniform float uLutSize;
uniform vec2 uTexel;      // 1 / source size
uniform float uGrain, uGrainSize, uSeed, uOutScale;
uniform float uHalation, uHalRadius;
uniform float uSoftness, uVignette;
uniform vec4 uCrop;       // visible part of the source, so the vignette follows the output frame
uniform float uDevGamma, uDevBlack, uDevWhite, uDevSat;
uniform vec3 uDevWb;

vec3 lut(vec3 c) {
  vec3 coord = clamp(c, 0.0, 1.0) * ((uLutSize - 1.0) / uLutSize) + 0.5 / uLutSize;
  return texture(uLut, coord).rgb;
}
float hash(vec2 p) { p = fract(p * vec2(443.897, 441.423)); p += dot(p, p.yx + 19.19); return fract((p.x + p.y) * p.x); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
float luma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }

vec3 toLin(vec3 c) { return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(0.04045, c)); }
vec3 toSrgb(vec3 c) { return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }

void main() {
  vec3 src = texture(uImage, vUv).rgb;

  // Softness: a gentle lens-and-film blur that takes the edge off phone sharpening.
  // Radius is a fraction of the frame, so it looks the same at any resolution.
  if (uSoftness > 0.0) {
    float longEdge = max(1.0 / uTexel.x, 1.0 / uTexel.y);
    float r = (0.35 + 0.9 * uSoftness) * 0.0011 * longEdge;
    vec3 acc = src * 0.2; float ws = 0.2;
    for (int i = 0; i < 8; i++) {
      float a = float(i) * 0.7854 + 0.39;
      vec2 d = vec2(cos(a), sin(a)) * uTexel;
      acc += texture(uImage, vUv + d * r).rgb * 0.13; ws += 0.13;
      acc += texture(uImage, vUv + d * r * 2.0).rgb * 0.05; ws += 0.05;
    }
    src = mix(src, acc / ws, min(1.0, uSoftness * 1.25));
  }

  // Vignette: optical light falloff toward the corners, applied in linear light
  // before the look, so darkened corners roll through the film curve naturally
  if (uVignette > 0.0) {
    vec2 q = (vUv - uCrop.xy) / uCrop.zw * 2.0 - 1.0;
    float rr = length(q * vec2(1.0, 0.92)) / 1.3;
    float fall = smoothstep(0.35, 1.0, rr);
    src = toSrgb(toLin(src) * (1.0 - uVignette * 0.85 * fall));
  }

  vec3 c = lut(src);

  // Halation: bright areas bleed a red-orange glow, like light scattering back through film base
  if (uHalation > 0.0) {
    // Spread is a fraction of the frame, so the glow looks the same at any resolution
    vec3 glow = vec3(0.0);
    float longEdge = max(1.0 / uTexel.x, 1.0 / uTexel.y);
    float r = uHalRadius * 0.03 * longEdge;
    float wsum = 0.0;
    for (int i = 0; i < 16; i++) {
      float a = float(i) * 0.3927 + 0.2;
      for (int k = 1; k <= 3; k++) {
        float w = 1.0 / float(k);
        vec2 off = vec2(cos(a), sin(a)) * r * float(k) / 3.0 * uTexel;
        vec3 s = lut(texture(uImage, vUv + off).rgb);
        glow += s * smoothstep(0.68, 0.97, luma(s)) * w;
        wsum += w;
      }
    }
    glow /= wsum;
    // Red-dominant, like light bouncing back through the film's red-sensitive layer
    // Real halation shows as a fringe where light spills onto darker surroundings;
    // areas that are already bright (an overcast sky) stay as they are
    float spill = 1.0 - 0.85 * smoothstep(0.45, 0.9, luma(c));
    c += glow * vec3(1.0, 0.3, 0.1) * uHalation * 3.2 * spill;
  }

  // Grain: luminance-weighted, strongest in midtones, sized in source pixels
  if (uGrain > 0.0) {
    vec2 p = vUv / uTexel / (uGrainSize * uOutScale) + uSeed;
    float n = (noise(p) + noise(p * 2.03 + 7.1) * 0.5) / 1.5 - 0.5;
    float l = luma(c);
    c += n * uGrain * 0.22 * (0.35 + 4.0 * l * (1.0 - l));
  }
  c = clamp(c, 0.0, 1.0);

  // Device emulation (display-referred approximation)
  c = pow(c, vec3(uDevGamma));
  float l = luma(c);
  c = mix(vec3(l), c, uDevSat);
  c *= uDevWb;
  c = uDevBlack + c * (uDevWhite - uDevBlack);
  outColor = vec4(clamp(c, 0.0, 1.0), 1.0);
}`;

export interface RenderState {
  grain: number; grainSize: number; halation: number; halationRadius: number;
  /** 0..1: gentle blur that softens over-sharpened detail. */
  softness?: number;
  /** 0..1: corner darkening. */
  vignette?: number;
  crop: [number, number, number, number];
  device: DeviceProfile | null;
  seed: number;
  outScale?: number; // source pixels per preview-source pixel, so texture keeps its size at full resolution
}

export class LabRenderer {
  readonly gl: WebGL2RenderingContext;
  private prog: WebGLProgram;
  private imgTex: WebGLTexture;
  private lutTex: WebGLTexture;
  private lutSize = 33;
  private imgW = 1; private imgH = 1;
  private loc: Record<string, WebGLUniformLocation | null> = {};

  constructor(readonly canvas: HTMLCanvasElement) {
    const gl = canvas.getContext("webgl2", { preserveDrawingBuffer: true, premultipliedAlpha: false });
    if (!gl) throw new Error("This browser doesn't support WebGL2, which Kinora Lab needs.");
    this.gl = gl;
    const sh = (type: number, src: string) => {
      const s = gl.createShader(type)!; gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) || "shader error");
      return s;
    };
    const prog = gl.createProgram()!;
    gl.attachShader(prog, sh(gl.VERTEX_SHADER, VERT)); gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FRAG));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog) || "link error");
    this.prog = prog;
    gl.useProgram(prog);
    for (const n of ["uImage", "uLut", "uLutSize", "uTexel", "uGrain", "uGrainSize", "uSeed", "uOutScale", "uHalation", "uHalRadius", "uSoftness", "uVignette", "uDevGamma", "uDevBlack", "uDevWhite", "uDevSat", "uDevWb", "uCrop"]) this.loc[n] = gl.getUniformLocation(prog, n);

    const buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const aPos = gl.getAttribLocation(prog, "aPos");
    gl.enableVertexAttribArray(aPos); gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);

    this.imgTex = gl.createTexture()!;
    this.lutTex = gl.createTexture()!;
    gl.uniform1i(this.loc.uImage, 0); gl.uniform1i(this.loc.uLut, 1);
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
    const gl = this.gl;
    this.lutSize = size;
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_3D, this.lutTex);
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

  get sourceSize() { return { w: this.imgW, h: this.imgH }; }

  render(s: RenderState, outW: number, outH: number) {
    const gl = this.gl, L = this.loc, d = s.device;
    if (this.canvas.width !== outW || this.canvas.height !== outH) { this.canvas.width = outW; this.canvas.height = outH; }
    gl.viewport(0, 0, outW, outH);
    gl.useProgram(this.prog);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.imgTex);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_3D, this.lutTex);
    gl.uniform1f(L.uLutSize, this.lutSize);
    gl.uniform2f(L.uTexel, 1 / this.imgW, 1 / this.imgH);
    gl.uniform1f(L.uGrain, s.grain); gl.uniform1f(L.uGrainSize, s.grainSize);
    gl.uniform1f(L.uSeed, s.seed); gl.uniform1f(L.uOutScale, s.outScale ?? 1);
    gl.uniform1f(L.uHalation, s.halation); gl.uniform1f(L.uHalRadius, s.halationRadius);
    gl.uniform1f(L.uSoftness, s.softness ?? 0); gl.uniform1f(L.uVignette, s.vignette ?? 0);
    gl.uniform1f(L.uDevGamma, d?.gamma ?? 1); gl.uniform1f(L.uDevBlack, d?.black ?? 0);
    gl.uniform1f(L.uDevWhite, d?.white ?? 1); gl.uniform1f(L.uDevSat, d?.sat ?? 1);
    gl.uniform3fv(L.uDevWb, d?.wb ?? [1, 1, 1]);
    gl.uniform4fv(L.uCrop, s.crop);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }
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
