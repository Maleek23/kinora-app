/**
 * Full-size photo render in tiles. A phone's GPU often can't hold a texture
 * over 4096 px, so a 48-100 MP photo is rendered a tile at a time, each tile
 * from just the part of the source it reads (tileSourceRect: the tile plus an
 * apron for the pass's local filters). Frame-wide effects come from one shared
 * set of textures built from the whole frame (renderer.globals): halation,
 * bloom and diffusion scatter and the skin mask. Grain, noise, leaks, edge
 * burn, vignette and mottle are computed from full-frame pixel coordinates, so
 * tiles join without seams; where the whole photo fits one texture, the tiled
 * result matches a single-pass render.
 *
 * Results stream out in strips (full width, one tile row tall, top-down) into
 * whichever file writer the caller picked, so memory stays at about one strip
 * plus the decoded source.
 *
 * Film upscale (x1.5, x2): each tile's source is enlarged on the GPU with a
 * Lanczos-3 filter (separable, with anti-ringing), then gently sharpened where
 * there's real edge detail, then the film pass runs at the new size, so grain
 * and texture are generated at the output resolution. It makes a larger file;
 * it adds no real detail.
 */

import { LabRenderer, tileSourceRect, type RenderState, type Target } from "./renderer";
import type { Strip } from "./imgenc";

export type SizeChoice = { kind: "original" } | { kind: "upscale"; factor: number } | { kind: "long"; edge: number };

export interface HiresOptions {
  src: Blob;
  /** Decode without converting to sRGB (Display P3 sources; the look's LUT converts). */
  p3?: boolean;
  lut: Float32Array; lutSize: number;
  headLut?: Float32Array | null;
  state: Omit<RenderState, "crop" | "device">;
  cropFor: (w: number, h: number) => [number, number, number, number];
  size: SizeChoice;
  /** 8: RGBA bytes per strip. 16: RGB 16-bit per strip (rendered in 32-bit float). */
  depth: 8 | 16;
  /** Largest output tile edge (default: 2048, or 1024 on 4096-texture devices and for 16-bit). */
  tile?: number;
  /** Pretend the GPU's texture limit is this (tests). */
  maxTexture?: number;
  onProgress?: (f: number) => void;
  signal?: AbortSignal;
}

export interface HiresPlan {
  /** Decoded source size. */
  srcW: number; srcH: number;
  /** The frame the film pass sees: the source, resized for a long-edge choice or enlarged for film upscale. */
  frameW: number; frameH: number;
  /** Output size (the frame with the crop applied). */
  width: number; height: number;
  tiles: number;
  tileSize: number;
}

export type StripSink = (s: Strip) => Promise<void> | void;

const decodeOpts = (p3?: boolean): ImageBitmapOptions | undefined => (p3 ? { colorSpaceConversion: "none" } : undefined);

/** Output size for a source and size choice, without decoding (for estimates). */
export function planSize(srcW: number, srcH: number, crop: [number, number, number, number], size: SizeChoice) {
  let fw = srcW, fh = srcH;
  const cropLong = Math.max(srcW * crop[2], srcH * crop[3]);
  if (size.kind === "long" && size.edge < cropLong) { const s = size.edge / cropLong; fw = Math.max(1, Math.round(srcW * s)); fh = Math.max(1, Math.round(srcH * s)); }
  if (size.kind === "upscale") { fw = Math.round(srcW * size.factor); fh = Math.round(srcH * size.factor); }
  return { frameW: fw, frameH: fh, width: Math.max(1, Math.round(fw * crop[2])), height: Math.max(1, Math.round(fh * crop[3])) };
}

export async function renderHires(o: HiresOptions, begin: (plan: HiresPlan) => StripSink | Promise<StripSink>): Promise<HiresPlan> {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 1;
  const r = new LabRenderer(canvas);
  const gl = r.gl;
  const owned: ImageBitmap[] = [];
  let up: Upscaler | null = null;
  try {
    let bmp = await createImageBitmap(o.src, decodeOpts(o.p3));
    owned.push(bmp);
    const crop = o.cropFor(bmp.width, bmp.height);
    const sz = planSize(bmp.width, bmp.height, crop, o.size);
    // Long-edge choice smaller than the photo: resize the source once (high quality), then render at 1:1
    if (o.size.kind === "long" && sz.frameW < bmp.width) {
      const small = await createImageBitmap(bmp, { resizeWidth: sz.frameW, resizeHeight: sz.frameH, resizeQuality: "high", ...decodeOpts(o.p3) });
      bmp.close(); owned.length = 0; // free the full-size decode now
      bmp = small; owned.push(bmp);
    }
    const factor = o.size.kind === "upscale" ? sz.frameW / bmp.width : 1;
    const upscale = factor > 1.001;
    const frameW = upscale ? sz.frameW : bmp.width, frameH = upscale ? sz.frameH : bmp.height;
    const W = sz.width, H = sz.height;
    const maxTex = Math.min(o.maxTexture ?? Infinity, gl.getParameter(gl.MAX_TEXTURE_SIZE) as number);
    r.setLut(o.lut, o.lutSize, o.headLut ? { data: o.headLut, size: o.lutSize } : null);

    r.beginTiles(frameW, frameH);
    const state: RenderState = { ...o.state, crop, device: null } as RenderState;
    // Halation, bloom, diffusion and skin-mask sources, filled from the full-resolution photo a piece at a time
    await r.prefill(state, { w: bmp.width, h: bmp.height, tile: (x, y, w, h) => createImageBitmap(bmp, x, y, w, h, decodeOpts(o.p3)) }, maxTex);
    const globals = r.globals(state);

    // Tile size: as large as fits (fewer tiles, less overlap), with the source part under the texture limit
    const float = o.depth === 16;
    let T = o.tile ?? (float || maxTex < 8192 ? 1024 : 2048);
    T = Math.min(T, Math.ceil(Math.max(W, H) / 16) * 16);
    const fits = (t: number) => {
      const rr = tileSourceRect(state, frameW, frameH, W, H, { x: Math.floor(W / 2 - t / 2), y: Math.floor(H / 2 - t / 2), w: t, h: t });
      return rr[2] - rr[0] + 8 <= maxTex && rr[3] - rr[1] + 8 <= maxTex;
    };
    while (T > 64 && !fits(T)) T = Math.floor(T / 2);
    T = Math.max(16, T - (T % 16)); // whole JPEG MCU rows per strip
    const target: Target | null = r.outputTarget(T, T, float);
    if (!target) throw new Error(float ? "This device can't render 16-bit images. Choose an 8-bit format." : "The photo couldn't be rendered.");
    if (upscale) up = new Upscaler(gl, o.p3);

    const cols = Math.ceil(W / T), rowsN = Math.ceil(H / T);
    const plan: HiresPlan = { srcW: bmp.width, srcH: bmp.height, frameW, frameH, width: W, height: H, tiles: cols * rowsN, tileSize: T };
    const sink = await begin(plan);
    const px8 = float ? null : new Uint8Array(T * T * 4);
    const pxF = float ? new Float32Array(T * T * 4) : null;
    let done = 0;
    for (let ty = 0; ty < rowsN; ty++) {
      const y0 = ty * T, th = Math.min(T, H - y0);
      const strip: Uint8Array | Uint16Array = float ? new Uint16Array(W * th * 3) : new Uint8Array(W * th * 4);
      for (let tx = 0; tx < cols; tx++) {
        if (o.signal?.aborted) throw new DOMException("Export cancelled", "AbortError");
        const x0 = tx * T, tw = Math.min(T, W - x0);
        const tile = { x: x0, y: y0, w: tw, h: th };
        const sr = tileSourceRect(state, frameW, frameH, W, H, tile);
        const fx0 = Math.max(0, sr[0]), fy0 = Math.max(0, sr[1]), fx1 = Math.min(frameW, sr[2]), fy1 = Math.min(frameH, sr[3]);
        if (upscale) {
          const tex = await up!.run(bmp, [fx0, fy0, fx1 - fx0, fy1 - fy0], factor, frameW, frameH);
          r.setTile(tex, [fx0, fy0, fx1 - fx0, fy1 - fy0]);
        } else {
          const part = await createImageBitmap(bmp, fx0, fy0, fx1 - fx0, fy1 - fy0, decodeOpts(o.p3));
          r.setTile(part, [fx0, fy0, fx1 - fx0, fy1 - fy0]);
          part.close();
        }
        r.drawTile(state, W, H, globals, tile, target);
        gl.bindFramebuffer(gl.FRAMEBUFFER, target.fb);
        if (float) {
          gl.readPixels(0, 0, tw, th, gl.RGBA, gl.FLOAT, pxF!);
          const s16 = strip as Uint16Array;
          for (let j = 0; j < th; j++) { // GL rows are bottom-up
            const so = (th - 1 - j) * tw * 4, d0 = (j * W + x0) * 3;
            for (let i = 0; i < tw; i++) for (let c = 0; c < 3; c++) {
              const v = pxF![so + i * 4 + c];
              s16[d0 + i * 3 + c] = v <= 0 ? 0 : v >= 1 ? 65535 : Math.round(v * 65535);
            }
          }
        } else {
          gl.readPixels(0, 0, tw, th, gl.RGBA, gl.UNSIGNED_BYTE, px8!);
          const s8 = strip as Uint8Array;
          for (let j = 0; j < th; j++) s8.set(px8!.subarray((th - 1 - j) * tw * 4, (th - j) * tw * 4), (j * W + x0) * 4);
        }
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        done++;
        o.onProgress?.(done / plan.tiles);
        await new Promise(res => setTimeout(res, 0)); // let the page breathe between tiles
      }
      await sink({ y: y0, rows: th, data: strip });
    }
    return plan;
  } finally {
    up?.dispose();
    for (const b of owned) b.close();
    gl.getExtension("WEBGL_lose_context")?.loseContext();
  }
}

// ------------------------------------------------------------------ film upscale

const VS = `#version 300 es
in vec2 aPos;
void main() { gl_Position = vec4(aPos, 0.0, 1.0); }`;

/**
 * One axis of a Lanczos-3 resize. Output pixel p (0 .. out size) of the region
 * starting at logical pixel uOff sits at source coordinate (uOff + p + 0.5) / f - 0.5;
 * six taps around it, read from a source region starting at uSrcOff and clamped
 * to the source frame. Anti-ringing: the result is pulled most of the way into
 * the range of the two nearest taps, so edges don't grow dark or light halos.
 */
const FS_LANCZOS = `#version 300 es
precision highp float;
out vec4 outColor;
uniform sampler2D uTex;
uniform vec2 uAxis;       // (1, 0) horizontal, (0, 1) vertical
uniform float uF, uOff, uSrcOff, uSrcMax; // scale, region start (logical px), texture region start and last pixel (source px, along the axis)
float lz(float x) {
  x = abs(x);
  if (x < 1e-5) return 1.0;
  if (x >= 3.0) return 0.0;
  float px = 3.14159265 * x;
  return 3.0 * sin(px) * sin(px / 3.0) / (px * px);
}
void main() {
  vec2 p = floor(gl_FragCoord.xy);
  float along = dot(p, uAxis), across = dot(p, uAxis.yx);
  float u = (uOff + along + 0.5) / uF - 0.5;
  float n0 = floor(u);
  vec3 acc = vec3(0.0); float ws = 0.0;
  vec3 lo = vec3(1e9), hi = vec3(-1e9);
  for (int k = -2; k <= 3; k++) {
    float n = n0 + float(k);
    float t = clamp(n, 0.0, uSrcMax) - uSrcOff;
    ivec2 ip = ivec2(uAxis * t + uAxis.yx * across);
    vec3 c = texelFetch(uTex, ip, 0).rgb;
    float w = lz(u - n);
    acc += c * w; ws += w;
    if (k == 0 || k == 1) { lo = min(lo, c); hi = max(hi, c); }
  }
  vec3 v = acc / ws;
  outColor = vec4(mix(v, clamp(v, lo, hi), 0.75), 1.0);
}`;

/**
 * Mild edge-aware sharpening after the enlargement: luminance detail against a
 * 3x3 blur, boosted only where it's above the noise floor and less on hard
 * edges (no halos), and never past the neighbourhood's own range.
 */
const FS_SHARPEN = `#version 300 es
precision highp float;
out vec4 outColor;
uniform sampler2D uTex;
uniform float uAmount;
vec3 at(ivec2 p) { ivec2 s = textureSize(uTex, 0); return texelFetch(uTex, clamp(p, ivec2(0), s - 1), 0).rgb; }
float luma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  vec3 c = at(p);
  vec3 n = at(p + ivec2(0, 1)), s = at(p - ivec2(0, 1)), e = at(p + ivec2(1, 0)), w = at(p - ivec2(1, 0));
  vec3 ne = at(p + ivec2(1, 1)), nw = at(p + ivec2(-1, 1)), se = at(p + ivec2(1, -1)), sw = at(p - ivec2(1, 1));
  vec3 blur = (4.0 * c + 2.0 * (n + s + e + w) + ne + nw + se + sw) / 16.0;
  vec3 lo = min(c, min(min(min(n, s), min(e, w)), min(min(ne, nw), min(se, sw))));
  vec3 hi = max(c, max(max(max(n, s), max(e, w)), max(max(ne, nw), max(se, sw))));
  float d = luma(c) - luma(blur);
  float amt = uAmount * smoothstep(0.003, 0.015, abs(d)) / (1.0 + abs(d) * 12.0);
  outColor = vec4(clamp(c + d * amt, lo, hi), 1.0);
}`;

/** Enlarges one region of the source at a time into a texture the film pass reads. */
class Upscaler {
  private progL: WebGLProgram; private progS: WebGLProgram;
  private inTex: WebGLTexture;
  private tA: { tex: WebGLTexture; fb: WebGLFramebuffer; w: number; h: number } | null = null;
  private tB: { tex: WebGLTexture; fb: WebGLFramebuffer; w: number; h: number } | null = null;
  private tC: { tex: WebGLTexture; fb: WebGLFramebuffer; w: number; h: number } | null = null;
  private half: boolean;
  constructor(private gl: WebGL2RenderingContext, private p3 = false) {
    this.progL = link(gl, VS, FS_LANCZOS);
    this.progS = link(gl, VS, FS_SHARPEN);
    this.inTex = gl.createTexture()!;
    this.half = !!gl.getExtension("EXT_color_buffer_float");
  }
  private target(old: Upscaler["tA"], w: number, h: number) {
    const gl = this.gl;
    if (old && old.w === w && old.h === h) return old;
    if (old) { gl.deleteTexture(old.tex); gl.deleteFramebuffer(old.fb); }
    const tex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    // Half float keeps the enlargement from being rounded to 8 bits before the film pass
    if (this.half) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.HALF_FLOAT, null);
    else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    const fb = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return { tex, fb, w, h };
  }

  /**
   * Enlarge the frame region `rect` (frame pixels, x y w h) of `src` by f. The
   * result is exactly rect.w x rect.h (a texture with that size is reallocated
   * when needed), so the film pass can map it 1:1.
   */
  async run(src: ImageBitmap, rect: [number, number, number, number], f: number, frameW: number, frameH: number): Promise<WebGLTexture> {
    const gl = this.gl;
    const [lx, ly, lw, lh] = rect;
    // Source pixels this region's taps reach (3 either side), clamped to the photo
    const sx0 = Math.max(0, Math.floor((lx + 0.5) / f - 0.5) - 3), sx1 = Math.min(src.width - 1, Math.ceil((lx + lw - 0.5) / f - 0.5) + 4);
    const sy0 = Math.max(0, Math.floor((ly + 0.5) / f - 0.5) - 3), sy1 = Math.min(src.height - 1, Math.ceil((ly + lh - 0.5) / f - 0.5) + 4);
    const sw = sx1 - sx0 + 1, sh = sy1 - sy0 + 1;
    void frameW; void frameH;
    const part = await createImageBitmap(src, sx0, sy0, sw, sh, this.p3 ? { colorSpaceConversion: "none" } : undefined);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.inTex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, part);
    part.close();
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST]]) gl.texParameteri(gl.TEXTURE_2D, k, v);

    gl.useProgram(this.progL);
    const U = (n: string) => gl.getUniformLocation(this.progL, n);
    gl.uniform1i(U("uTex"), 0);
    gl.uniform1f(U("uF"), f);
    // Horizontal: (sw x sh) -> (lw x sh)
    this.tA = this.target(this.tA, lw, sh);
    gl.bindTexture(gl.TEXTURE_2D, this.inTex); // (re)allocating a target binds it on this unit
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.tA.fb); gl.viewport(0, 0, lw, sh);
    gl.uniform2f(U("uAxis"), 1, 0); gl.uniform1f(U("uOff"), lx); gl.uniform1f(U("uSrcOff"), sx0); gl.uniform1f(U("uSrcMax"), src.width - 1);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    // Vertical: (lw x sh) -> (lw x lh)
    this.tB = this.target(this.tB, lw, lh);
    gl.bindTexture(gl.TEXTURE_2D, this.tA.tex);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.tB.fb); gl.viewport(0, 0, lw, lh);
    gl.uniform2f(U("uAxis"), 0, 1); gl.uniform1f(U("uOff"), ly); gl.uniform1f(U("uSrcOff"), sy0); gl.uniform1f(U("uSrcMax"), src.height - 1);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    this.tC = this.target(this.tC, lw, lh);
    gl.useProgram(this.progS);
    gl.uniform1i(gl.getUniformLocation(this.progS, "uTex"), 0);
    gl.uniform1f(gl.getUniformLocation(this.progS, "uAmount"), f >= 1.75 ? 0.6 : 0.45);
    gl.bindTexture(gl.TEXTURE_2D, this.tB.tex);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.tC.fb); gl.viewport(0, 0, lw, lh);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return this.tC.tex;
  }
  dispose() {
    const gl = this.gl;
    for (const t of [this.tA, this.tB, this.tC]) if (t) { gl.deleteTexture(t.tex); gl.deleteFramebuffer(t.fb); }
    gl.deleteTexture(this.inTex);
  }
}

function link(gl: WebGL2RenderingContext, vs: string, fs: string): WebGLProgram {
  const sh = (type: number, src: string) => {
    const s = gl.createShader(type)!; gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) || "shader error");
    return s;
  };
  const p = gl.createProgram()!;
  gl.attachShader(p, sh(gl.VERTEX_SHADER, vs)); gl.attachShader(p, sh(gl.FRAGMENT_SHADER, fs));
  gl.bindAttribLocation(p, 0, "aPos");
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) || "link error");
  return p;
}
