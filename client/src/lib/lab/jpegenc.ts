/**
 * Baseline JPEG encoder that takes the picture strip by strip, for exports too
 * large for one canvas (iOS Safari caps a canvas at 16.7 MP, so canvas.toBlob
 * can't make a 24 or 48 MP JPEG there). Standard IJG quality scaling and
 * Huffman tables, so quality 0.92 here means what it means in a browser.
 * 4:4:4 chroma at quality >= 0.9 (film grain has colour detail), 4:2:0 below.
 * The ICC profile goes in APP2.
 *
 * Strips are RGBA, top-down. Every strip but the last must be a multiple of 16 rows.
 */

import { iccApp2, type ColorTag, type Strip } from "./imgenc";

const ZIGZAG = new Uint8Array([
  0, 1, 5, 6, 14, 15, 27, 28, 2, 4, 7, 13, 16, 26, 29, 42, 3, 8, 12, 17, 25, 30, 41, 43, 9, 11, 18, 24, 31, 40, 44, 53,
  10, 19, 23, 32, 39, 45, 52, 54, 20, 22, 33, 38, 46, 51, 55, 60, 21, 34, 37, 47, 50, 56, 59, 61, 35, 36, 48, 49, 57, 58, 62, 63,
]);
const STD_Y = [16, 11, 10, 16, 24, 40, 51, 61, 12, 12, 14, 19, 26, 58, 60, 55, 14, 13, 16, 24, 40, 57, 69, 56, 14, 17, 22, 29, 51, 87, 80, 62,
  18, 22, 37, 56, 68, 109, 103, 77, 24, 35, 55, 64, 81, 104, 113, 92, 49, 64, 78, 87, 103, 121, 120, 101, 72, 92, 95, 98, 112, 100, 103, 99];
const STD_C = [17, 18, 24, 47, 99, 99, 99, 99, 18, 21, 26, 66, 99, 99, 99, 99, 24, 26, 56, 99, 99, 99, 99, 99, 47, 66, 99, 99, 99, 99, 99, 99,
  99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99];
// Annex K Huffman tables: code counts per length 1..16, then the symbols
const DC_Y_BITS = [0, 1, 5, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0], DC_Y_VAL = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
const DC_C_BITS = [0, 3, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0], DC_C_VAL = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
const AC_Y_BITS = [0, 2, 1, 3, 3, 2, 4, 3, 5, 5, 4, 4, 0, 0, 1, 0x7d];
const AC_Y_VAL = [0x01, 0x02, 0x03, 0x00, 0x04, 0x11, 0x05, 0x12, 0x21, 0x31, 0x41, 0x06, 0x13, 0x51, 0x61, 0x07, 0x22, 0x71, 0x14, 0x32, 0x81, 0x91, 0xa1, 0x08,
  0x23, 0x42, 0xb1, 0xc1, 0x15, 0x52, 0xd1, 0xf0, 0x24, 0x33, 0x62, 0x72, 0x82, 0x09, 0x0a, 0x16, 0x17, 0x18, 0x19, 0x1a, 0x25, 0x26, 0x27, 0x28,
  0x29, 0x2a, 0x34, 0x35, 0x36, 0x37, 0x38, 0x39, 0x3a, 0x43, 0x44, 0x45, 0x46, 0x47, 0x48, 0x49, 0x4a, 0x53, 0x54, 0x55, 0x56, 0x57, 0x58, 0x59,
  0x5a, 0x63, 0x64, 0x65, 0x66, 0x67, 0x68, 0x69, 0x6a, 0x73, 0x74, 0x75, 0x76, 0x77, 0x78, 0x79, 0x7a, 0x83, 0x84, 0x85, 0x86, 0x87, 0x88, 0x89,
  0x8a, 0x92, 0x93, 0x94, 0x95, 0x96, 0x97, 0x98, 0x99, 0x9a, 0xa2, 0xa3, 0xa4, 0xa5, 0xa6, 0xa7, 0xa8, 0xa9, 0xaa, 0xb2, 0xb3, 0xb4, 0xb5, 0xb6,
  0xb7, 0xb8, 0xb9, 0xba, 0xc2, 0xc3, 0xc4, 0xc5, 0xc6, 0xc7, 0xc8, 0xc9, 0xca, 0xd2, 0xd3, 0xd4, 0xd5, 0xd6, 0xd7, 0xd8, 0xd9, 0xda, 0xe1, 0xe2,
  0xe3, 0xe4, 0xe5, 0xe6, 0xe7, 0xe8, 0xe9, 0xea, 0xf1, 0xf2, 0xf3, 0xf4, 0xf5, 0xf6, 0xf7, 0xf8, 0xf9, 0xfa];
const AC_C_BITS = [0, 2, 1, 2, 4, 4, 3, 4, 7, 5, 4, 4, 0, 1, 2, 0x77];
const AC_C_VAL = [0x00, 0x01, 0x02, 0x03, 0x11, 0x04, 0x05, 0x21, 0x31, 0x06, 0x12, 0x41, 0x51, 0x07, 0x61, 0x71, 0x13, 0x22, 0x32, 0x81, 0x08, 0x14, 0x42, 0x91,
  0xa1, 0xb1, 0xc1, 0x09, 0x23, 0x33, 0x52, 0xf0, 0x15, 0x62, 0x72, 0xd1, 0x0a, 0x16, 0x24, 0x34, 0xe1, 0x25, 0xf1, 0x17, 0x18, 0x19, 0x1a, 0x26,
  0x27, 0x28, 0x29, 0x2a, 0x35, 0x36, 0x37, 0x38, 0x39, 0x3a, 0x43, 0x44, 0x45, 0x46, 0x47, 0x48, 0x49, 0x4a, 0x53, 0x54, 0x55, 0x56, 0x57, 0x58,
  0x59, 0x5a, 0x63, 0x64, 0x65, 0x66, 0x67, 0x68, 0x69, 0x6a, 0x73, 0x74, 0x75, 0x76, 0x77, 0x78, 0x79, 0x7a, 0x82, 0x83, 0x84, 0x85, 0x86, 0x87,
  0x88, 0x89, 0x8a, 0x92, 0x93, 0x94, 0x95, 0x96, 0x97, 0x98, 0x99, 0x9a, 0xa2, 0xa3, 0xa4, 0xa5, 0xa6, 0xa7, 0xa8, 0xa9, 0xaa, 0xb2, 0xb3, 0xb4,
  0xb5, 0xb6, 0xb7, 0xb8, 0xb9, 0xba, 0xc2, 0xc3, 0xc4, 0xc5, 0xc6, 0xc7, 0xc8, 0xc9, 0xca, 0xd2, 0xd3, 0xd4, 0xd5, 0xd6, 0xd7, 0xd8, 0xd9, 0xda,
  0xe2, 0xe3, 0xe4, 0xe5, 0xe6, 0xe7, 0xe8, 0xe9, 0xea, 0xf2, 0xf3, 0xf4, 0xf5, 0xf6, 0xf7, 0xf8, 0xf9, 0xfa];

/** Huffman code (value) and length per symbol. */
function huffTable(bits: number[], vals: number[]) {
  const code = new Uint16Array(256), len = new Uint8Array(256);
  let k = 0, c = 0;
  for (let l = 1; l <= 16; l++) {
    for (let i = 0; i < bits[l - 1]; i++) { code[vals[k]] = c; len[vals[k]] = l; k++; c++; }
    c <<= 1;
  }
  return { code, len };
}
const HT = { dcY: huffTable(DC_Y_BITS, DC_Y_VAL), dcC: huffTable(DC_C_BITS, DC_C_VAL), acY: huffTable(AC_Y_BITS, AC_Y_VAL), acC: huffTable(AC_C_BITS, AC_C_VAL) };

/** IJG quality scaling (quality 1..100). */
function quantTable(base: number[], q: number) {
  const s = q < 50 ? 5000 / q : 200 - 2 * q;
  return base.map(v => Math.min(255, Math.max(1, Math.floor((v * s + 50) / 100))));
}

const AAN = [1, 1.387039845, 1.306562965, 1.175875602, 1, 0.785694958, 0.5411961, 0.275899379];

export class JpegStreamEncoder {
  private parts: BlobPart[] = [];
  private buf = new Uint8Array(1 << 20);
  private bp = 0;
  private bitBuf = 0;
  private bitCnt = 0;
  private qY: Uint8Array; private qC: Uint8Array;
  private fY = new Float32Array(64); private fC = new Float32Array(64);
  private sub: boolean; // 4:2:0
  private dcY = 0; private dcCb = 0; private dcCr = 0;
  private rowsDone = 0;
  private blk = new Float32Array(64);
  private out = new Int32Array(64);
  private Y: Float32Array; private Cb: Float32Array; private Cr: Float32Array;

  constructor(readonly width: number, readonly height: number, quality = 0.92, tag: ColorTag = "srgb") {
    const q = Math.min(100, Math.max(1, Math.round(quality * 100)));
    this.sub = q < 90;
    const qy = quantTable(STD_Y, q), qc = quantTable(STD_C, q);
    this.qY = new Uint8Array(64); this.qC = new Uint8Array(64);
    for (let i = 0; i < 64; i++) { this.qY[ZIGZAG[i]] = qy[i]; this.qC[ZIGZAG[i]] = qc[i]; }
    // Divisors folded with the AAN DCT scale factors
    for (let r = 0, k = 0; r < 8; r++) for (let c = 0; c < 8; c++, k++) {
      this.fY[k] = 1 / (qy[k] * AAN[r] * AAN[c] * 8);
      this.fC[k] = 1 / (qc[k] * AAN[r] * AAN[c] * 8);
    }
    const mcu = this.sub ? 16 : 8;
    this.Y = new Float32Array(mcu * width + 16 * mcu); this.Cb = new Float32Array(mcu * width + 16 * mcu); this.Cr = new Float32Array(mcu * width + 16 * mcu);
    this.header(tag);
  }

  private bytes(a: ArrayLike<number>) { for (let i = 0; i < a.length; i++) this.byte(a[i]); }
  private byte(v: number) {
    if (this.bp === this.buf.length) this.flushBuf();
    this.buf[this.bp++] = v;
  }
  private flushBuf() { if (this.bp) { this.parts.push(this.buf.slice(0, this.bp)); this.bp = 0; } }
  private word(v: number) { this.byte(v >> 8); this.byte(v & 255); }

  private header(tag: ColorTag) {
    this.bytes([0xff, 0xd8]);
    this.bytes([0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0]); // JFIF 1.01, aspect 1:1
    this.bytes(iccApp2(tag));
    // DQT
    this.bytes([0xff, 0xdb]); this.word(132);
    // qY / qC are already in zigzag order, as DQT wants them
    this.byte(0); this.bytes(this.qY);
    this.byte(1); this.bytes(this.qC);
    // SOF0
    const s = this.sub ? 0x22 : 0x11;
    this.bytes([0xff, 0xc0]); this.word(17); this.byte(8); this.word(this.height); this.word(this.width); this.byte(3);
    this.bytes([1, s, 0, 2, 0x11, 1, 3, 0x11, 1]);
    // DHT
    const dht = (cls: number, bits: number[], vals: number[]) => {
      this.bytes([0xff, 0xc4]); this.word(2 + 1 + 16 + vals.length); this.byte(cls); this.bytes(bits); this.bytes(vals);
    };
    dht(0x00, DC_Y_BITS, DC_Y_VAL); dht(0x10, AC_Y_BITS, AC_Y_VAL); dht(0x01, DC_C_BITS, DC_C_VAL); dht(0x11, AC_C_BITS, AC_C_VAL);
    // SOS
    this.bytes([0xff, 0xda]); this.word(12); this.byte(3); this.bytes([1, 0x00, 2, 0x11, 3, 0x11, 0, 63, 0]);
  }

  private bits(code: number, len: number) {
    this.bitBuf = (this.bitBuf << len) | code; this.bitCnt += len;
    while (this.bitCnt >= 8) {
      const b = (this.bitBuf >>> (this.bitCnt - 8)) & 255;
      this.byte(b); if (b === 0xff) this.byte(0);
      this.bitCnt -= 8;
    }
    this.bitBuf &= (1 << this.bitCnt) - 1;
  }

  /** Forward DCT (AAN), quantise, Huffman-code one 8x8 block. Returns the new DC. */
  private block(d: Float32Array, f: Float32Array, dcPrev: number, dc: { code: Uint16Array; len: Uint8Array }, ac: { code: Uint16Array; len: Uint8Array }): number {
    for (let i = 0; i < 64; i += 8) {
      const t0 = d[i] + d[i + 7], t7 = d[i] - d[i + 7], t1 = d[i + 1] + d[i + 6], t6 = d[i + 1] - d[i + 6];
      const t2 = d[i + 2] + d[i + 5], t5 = d[i + 2] - d[i + 5], t3 = d[i + 3] + d[i + 4], t4 = d[i + 3] - d[i + 4];
      let t10 = t0 + t3; const t13 = t0 - t3; let t11 = t1 + t2; const t12 = t1 - t2;
      d[i] = t10 + t11; d[i + 4] = t10 - t11;
      const z1 = (t12 + t13) * 0.707106781; d[i + 2] = t13 + z1; d[i + 6] = t13 - z1;
      t10 = t4 + t5; t11 = t5 + t6; const t12b = t6 + t7;
      const z5 = (t10 - t12b) * 0.382683433, z2 = 0.5411961 * t10 + z5, z4 = 1.306562965 * t12b + z5, z3 = t11 * 0.707106781;
      const z11 = t7 + z3, z13 = t7 - z3;
      d[i + 5] = z13 + z2; d[i + 3] = z13 - z2; d[i + 1] = z11 + z4; d[i + 7] = z11 - z4;
    }
    for (let i = 0; i < 8; i++) {
      const t0 = d[i] + d[i + 56], t7 = d[i] - d[i + 56], t1 = d[i + 8] + d[i + 48], t6 = d[i + 8] - d[i + 48];
      const t2 = d[i + 16] + d[i + 40], t5 = d[i + 16] - d[i + 40], t3 = d[i + 24] + d[i + 32], t4 = d[i + 24] - d[i + 32];
      let t10 = t0 + t3; const t13 = t0 - t3; let t11 = t1 + t2; const t12 = t1 - t2;
      d[i] = t10 + t11; d[i + 32] = t10 - t11;
      const z1 = (t12 + t13) * 0.707106781; d[i + 16] = t13 + z1; d[i + 48] = t13 - z1;
      t10 = t4 + t5; t11 = t5 + t6; const t12b = t6 + t7;
      const z5 = (t10 - t12b) * 0.382683433, z2 = 0.5411961 * t10 + z5, z4 = 1.306562965 * t12b + z5, z3 = t11 * 0.707106781;
      const z11 = t7 + z3, z13 = t7 - z3;
      d[i + 40] = z13 + z2; d[i + 24] = z13 - z2; d[i + 8] = z11 + z4; d[i + 56] = z11 - z4;
    }
    const o = this.out;
    for (let i = 0; i < 64; i++) { const v = d[i] * f[i]; o[ZIGZAG[i]] = v < 0 ? -Math.round(-v) : Math.round(v); }
    // DC
    const diff = o[0] - dcPrev;
    this.coef(diff, dc);
    // AC
    let last = 63; while (last > 0 && o[last] === 0) last--;
    let run = 0;
    for (let k = 1; k <= last; k++) {
      if (o[k] === 0) { run++; continue; }
      while (run > 15) { this.bits(ac.code[0xf0], ac.len[0xf0]); run -= 16; }
      this.coefAc(o[k], run, ac); run = 0;
    }
    if (last < 63) this.bits(ac.code[0], ac.len[0]);
    return o[0];
  }
  private coef(v: number, t: { code: Uint16Array; len: Uint8Array }) {
    const a = v < 0 ? -v : v; let n = 0; while ((a >> n) > 0) n++;
    this.bits(t.code[n], t.len[n]);
    if (n) this.bits(v < 0 ? (v - 1) & ((1 << n) - 1) : v, n);
  }
  private coefAc(v: number, run: number, t: { code: Uint16Array; len: Uint8Array }) {
    const a = v < 0 ? -v : v; let n = 0; while ((a >> n) > 0) n++;
    const sym = (run << 4) | n;
    this.bits(t.code[sym], t.len[sym]);
    this.bits(v < 0 ? (v - 1) & ((1 << n) - 1) : v, n);
  }

  /** Encode rows (top-down RGBA). All strips but the last must be a multiple of 16 rows. */
  push(s: Strip) {
    const w = this.width, mcu = this.sub ? 16 : 8, data = s.data as Uint8Array;
    const W = Math.ceil(w / mcu) * mcu;
    const { Y, Cb, Cr } = this;
    for (let r0 = 0; r0 < s.rows; r0 += mcu) {
      // One MCU row into planes, edge pixels repeated into the padding
      for (let r = 0; r < mcu; r++) {
        const sy = Math.min(r0 + r, s.rows - 1), o = sy * w * 4;
        for (let x = 0; x < W; x++) {
          const i = o + Math.min(x, w - 1) * 4, R = data[i], G = data[i + 1], B = data[i + 2];
          const k = r * W + x;
          Y[k] = 0.299 * R + 0.587 * G + 0.114 * B - 128;
          Cb[k] = -0.168735892 * R - 0.331264108 * G + 0.5 * B;
          Cr[k] = 0.5 * R - 0.418687589 * G - 0.081312411 * B;
        }
      }
      const blk = this.blk;
      for (let bx = 0; bx < W; bx += mcu) {
        if (this.sub) {
          for (const [ox, oy] of [[0, 0], [8, 0], [0, 8], [8, 8]]) {
            for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) blk[y * 8 + x] = Y[(oy + y) * W + bx + ox + x];
            this.dcY = this.block(blk, this.fY, this.dcY, HT.dcY, HT.acY);
          }
          for (const [P, which] of [[Cb, 0], [Cr, 1]] as [Float32Array, number][]) {
            for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
              const k = (y * 2) * W + bx + x * 2;
              blk[y * 8 + x] = (P[k] + P[k + 1] + P[k + W] + P[k + W + 1]) * 0.25;
            }
            if (which === 0) this.dcCb = this.block(blk, this.fC, this.dcCb, HT.dcC, HT.acC);
            else this.dcCr = this.block(blk, this.fC, this.dcCr, HT.dcC, HT.acC);
          }
        } else {
          for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) blk[y * 8 + x] = Y[y * W + bx + x];
          this.dcY = this.block(blk, this.fY, this.dcY, HT.dcY, HT.acY);
          for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) blk[y * 8 + x] = Cb[y * W + bx + x];
          this.dcCb = this.block(blk, this.fC, this.dcCb, HT.dcC, HT.acC);
          for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) blk[y * 8 + x] = Cr[y * W + bx + x];
          this.dcCr = this.block(blk, this.fC, this.dcCr, HT.dcC, HT.acC);
        }
      }
    }
    this.rowsDone += s.rows;
  }

  finish(): Blob {
    if (this.rowsDone !== this.height) throw new Error(`JPEG: ${this.rowsDone} of ${this.height} rows written`);
    if (this.bitCnt > 0) this.bits((1 << (8 - this.bitCnt)) - 1, 8 - this.bitCnt); // pad with 1s
    this.bytes([0xff, 0xd9]);
    this.flushBuf();
    return new Blob(this.parts, { type: "image/jpeg" });
  }
}
