/**
 * Photo file writers for full-size exports, fed strip by strip so a 48-100 MP
 * picture never needs one canvas: PNG (8 or 16 bits per channel) and TIFF
 * (16 bits, uncompressed or deflate), both colour-tagged with an ICC profile,
 * plus an ICC segment for JPEGs from canvas.toBlob. No dependencies: deflate
 * comes from the browser's CompressionStream.
 *
 * Strips arrive top-down: 8-bit as RGBA (as WebGL reads it), 16-bit as RGB.
 */

export type ColorTag = "srgb" | "p3";

/** A strip of rows of the finished picture, top-down. */
export interface Strip {
  /** First row of the strip in the picture. */
  y: number;
  rows: number;
  /** 8-bit: RGBA, width * rows * 4. 16-bit: RGB, width * rows * 3. */
  data: Uint8Array | Uint8ClampedArray | Uint16Array;
}

// ------------------------------------------------------------------ ICC

const D50: [number, number, number] = [0.9642, 1, 0.8249];
/** Colorants adapted to D50 (Bradford), as ICC v2 display profiles store them. */
const PRIMARIES: Record<ColorTag, { name: string; rgb: [number, number, number][] }> = {
  srgb: { name: "sRGB IEC61966-2.1", rgb: [[0.4360747, 0.2225045, 0.0139322], [0.3850649, 0.7168786, 0.0971045], [0.1430804, 0.0606169, 0.7141733]] },
  p3: { name: "Display P3", rgb: [[0.515102, 0.241182, -0.00105], [0.291965, 0.692236, 0.041882], [0.157153, 0.066582, 0.784073]] },
};

const iccCache = new Map<ColorTag, Uint8Array>();

/**
 * A small ICC v2 display profile: sRGB or Display P3 primaries (D65 white, PCS
 * D50) and the sRGB tone curve as a 1024-point table, which every reader
 * (browsers, Photoshop, Lightroom, ImageMagick/LittleCMS, macOS) understands.
 */
export function iccProfile(tag: ColorTag): Uint8Array {
  const hit = iccCache.get(tag);
  if (hit) return hit;
  const pr = PRIMARIES[tag];
  const parts: { sig: string; data: Uint8Array }[] = [];
  const text = (s: string) => new TextEncoder().encode(s);
  const be32 = (v: number) => [(v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255];
  const s15 = (v: number) => be32(Math.round(v * 65536) >>> 0);
  const xyz = (v: [number, number, number]) => new Uint8Array([...text("XYZ "), 0, 0, 0, 0, ...s15(v[0]), ...s15(v[1]), ...s15(v[2])]);
  // desc: textDescriptionType (ASCII, empty Unicode and ScriptCode parts)
  const name = text(pr.name);
  const desc = new Uint8Array(12 + name.length + 1 + 8 + 3 + 67);
  desc.set(text("desc")); desc.set(be32(name.length + 1), 8); desc.set(name, 12);
  parts.push({ sig: "desc", data: desc });
  const cprt = text("No copyright, use freely");
  const ct = new Uint8Array(8 + cprt.length + 1); ct.set(text("text")); ct.set(cprt, 8);
  parts.push({ sig: "cprt", data: ct });
  parts.push({ sig: "wtpt", data: xyz(D50) });
  parts.push({ sig: "rXYZ", data: xyz(pr.rgb[0]) }, { sig: "gXYZ", data: xyz(pr.rgb[1]) }, { sig: "bXYZ", data: xyz(pr.rgb[2]) });
  const N = 1024, curv = new Uint8Array(12 + N * 2);
  curv.set(text("curv")); curv.set(be32(N), 8);
  for (let i = 0; i < N; i++) {
    const e = i / (N - 1), l = e <= 0.04045 ? e / 12.92 : Math.pow((e + 0.055) / 1.055, 2.4);
    const v = Math.round(l * 65535); curv[12 + i * 2] = v >> 8; curv[13 + i * 2] = v & 255;
  }
  const trcIndex = parts.length;
  parts.push({ sig: "rTRC", data: curv });
  // gTRC and bTRC share the red curve's data (allowed by the spec, saves 4 KB)
  const tags = [...parts.map(p => p.sig), "gTRC", "bTRC"];
  const tableSize = 4 + tags.length * 12;
  let off = 128 + tableSize;
  const offsets: number[] = [];
  for (const p of parts) { offsets.push(off); off += (p.data.length + 3) & ~3; }
  const total = off;
  const out = new Uint8Array(total);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, total);
  out.set(text("lcms"), 4);
  dv.setUint32(8, 0x02100000);
  out.set(text("mntr"), 12); out.set(text("RGB "), 16); out.set(text("XYZ "), 20);
  const d = new Date(Date.UTC(2026, 0, 1));
  [d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate(), 0, 0, 0].forEach((v, i) => dv.setUint16(24 + i * 2, v));
  out.set(text("acsp"), 36);
  dv.setUint32(64, 0); // perceptual
  out.set(s15(D50[0]), 68); out.set(s15(D50[1]), 72); out.set(s15(D50[2]), 76);
  dv.setUint32(128, tags.length);
  tags.forEach((sig, i) => {
    const pi = i < parts.length ? i : trcIndex;
    out.set(text(sig), 132 + i * 12);
    dv.setUint32(136 + i * 12, offsets[pi]);
    dv.setUint32(140 + i * 12, parts[pi].data.length);
  });
  parts.forEach((p, i) => out.set(p.data, offsets[i]));
  iccCache.set(tag, out);
  return out;
}

/** Put an ICC profile (APP2) into a JPEG right after its JFIF/APP0 segment, unless it already has one. */
export async function tagJpeg(blob: Blob, tag: ColorTag): Promise<Blob> {
  const head = new Uint8Array(await blob.slice(0, 64 * 1024).arrayBuffer());
  if (head[0] !== 0xff || head[1] !== 0xd8) return blob;
  let p = 2;
  while (p + 4 < head.length && head[p] === 0xff) {
    const m = head[p + 1], len = (head[p + 2] << 8) | head[p + 3];
    if (m === 0xe2 && String.fromCharCode(...head.subarray(p + 4, p + 15)) === "ICC_PROFILE") return blob;
    if (m !== 0xe0 && m !== 0xe1) break; // insert after APP0/APP1
    p += 2 + len;
  }
  return new Blob([blob.slice(0, p), iccApp2(tag), blob.slice(p)], { type: "image/jpeg" });
}

/** APP2 ICC_PROFILE marker segment (one chunk; the profile is ~2.6 KB). */
export function iccApp2(tag: ColorTag): Uint8Array {
  const icc = iccProfile(tag);
  const seg = new Uint8Array(4 + 14 + icc.length);
  const len = seg.length - 2;
  seg.set([0xff, 0xe2, len >> 8, len & 255]);
  seg.set(new TextEncoder().encode("ICC_PROFILE\0"), 4);
  seg[16] = 1; seg[17] = 1;
  seg.set(icc, 18);
  return seg;
}

// ------------------------------------------------------------------ deflate helpers

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
  return t;
})();
export function crc32(parts: Uint8Array[], init = 0xffffffff): number {
  let c = init;
  for (const b of parts) for (let i = 0; i < b.length; i++) c = CRC_TABLE[(c ^ b[i]) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

export const canDeflate = () => typeof CompressionStream !== "undefined";

/**
 * A zlib (RFC 1950) stream from the browser's CompressionStream: write bytes
 * in, collect compressed chunks as they come out (so input and output don't
 * both sit in memory).
 */
class Zlib {
  private writer: WritableStreamDefaultWriter<Uint8Array>;
  readonly out: Uint8Array[] = [];
  private done: Promise<void>;
  constructor(onChunk?: (c: Uint8Array) => void) {
    const cs = new CompressionStream("deflate");
    this.writer = cs.writable.getWriter();
    const reader = cs.readable.getReader();
    this.done = (async () => {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        if (onChunk) onChunk(value); else this.out.push(value);
      }
    })();
  }
  write(b: Uint8Array) { return this.writer.write(b); }
  async close() { await this.writer.close(); await this.done; }
}

// ------------------------------------------------------------------ PNG

/**
 * PNG, 8 or 16 bits per channel RGB, Paeth-filtered, deflated as it streams.
 * Colour tag: an sRGB chunk for sRGB, an ICC profile (iCCP) for Display P3.
 */
export class PngWriter {
  private parts: BlobPart[] = [];
  private z: Zlib;
  private prev: Uint8Array;
  private cur: Uint8Array;
  private pending: Uint8Array[] = [];
  private pendingBytes = 0;
  private rowsDone = 0;
  private bpp: number;

  constructor(readonly width: number, readonly height: number, readonly depth: 8 | 16, tag: ColorTag = "srgb") {
    this.bpp = depth === 16 ? 6 : 3;
    const sig = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
    this.parts.push(sig);
    const ihdr = new Uint8Array(13), dv = new DataView(ihdr.buffer);
    dv.setUint32(0, width); dv.setUint32(4, height); ihdr[8] = depth; ihdr[9] = 2; // truecolour
    this.chunk("IHDR", ihdr);
    if (tag === "srgb") {
      this.chunk("sRGB", new Uint8Array([0])); // perceptual
      const g = new Uint8Array(4); new DataView(g.buffer).setUint32(0, 45455); this.chunk("gAMA", g);
    } else {
      // iCCP: name, NUL, method 0, zlib-compressed profile (stored uncompressed in a zlib wrapper)
      const name = new TextEncoder().encode("Display P3");
      const prof = zlibStored(iccProfile(tag));
      const c = new Uint8Array(name.length + 2 + prof.length);
      c.set(name); c[name.length + 1] = 0; c.set(prof, name.length + 2);
      this.chunk("iCCP", c);
    }
    this.prev = new Uint8Array(width * this.bpp);
    this.cur = new Uint8Array(width * this.bpp);
    this.z = new Zlib(c => this.idat(c));
  }

  private chunk(type: string, data: Uint8Array) {
    const head = new Uint8Array(8), dv = new DataView(head.buffer);
    dv.setUint32(0, data.length);
    const t = new TextEncoder().encode(type);
    head.set(t, 4);
    const crc = new Uint8Array(4);
    new DataView(crc.buffer).setUint32(0, crc32([t, data]));
    this.parts.push(head, data, crc);
  }

  // Compressed output comes in small pieces; gather them into ~1 MB IDAT chunks
  private idat(c: Uint8Array) {
    this.pending.push(c); this.pendingBytes += c.length;
    if (this.pendingBytes >= 1 << 20) this.flushIdat();
  }
  private flushIdat() {
    if (!this.pendingBytes) return;
    const d = new Uint8Array(this.pendingBytes);
    let o = 0; for (const p of this.pending) { d.set(p, o); o += p.length; }
    this.pending = []; this.pendingBytes = 0;
    this.chunk("IDAT", d);
  }

  /** Add rows (top-down). 8-bit strips are RGBA, 16-bit strips RGB. */
  async push(s: Strip) {
    const w = this.width, bpp = this.bpp, n = w * bpp;
    const block = new Uint8Array(s.rows * (n + 1));
    for (let r = 0; r < s.rows; r++) {
      const cur = this.cur;
      if (this.depth === 16) {
        const src = s.data as Uint16Array, o = r * w * 3;
        for (let i = 0; i < w * 3; i++) { const v = src[o + i]; cur[i * 2] = v >> 8; cur[i * 2 + 1] = v & 255; }
      } else {
        const src = s.data as Uint8Array, o = r * w * 4;
        for (let x = 0; x < w; x++) { cur[x * 3] = src[o + x * 4]; cur[x * 3 + 1] = src[o + x * 4 + 1]; cur[x * 3 + 2] = src[o + x * 4 + 2]; }
      }
      // Paeth filter: the best single filter for photographs
      const base = r * (n + 1), prev = this.prev;
      block[base] = 4;
      for (let i = 0; i < n; i++) {
        const a = i >= bpp ? cur[i - bpp] : 0, b = prev[i], c = i >= bpp ? prev[i - bpp] : 0;
        const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
        const pred = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
        block[base + 1 + i] = (cur[i] - pred) & 255;
      }
      this.cur = prev; this.prev = cur;
    }
    this.rowsDone += s.rows;
    await this.z.write(block);
  }

  async finish(): Promise<Blob> {
    if (this.rowsDone !== this.height) throw new Error(`PNG: ${this.rowsDone} of ${this.height} rows written`);
    await this.z.close();
    this.flushIdat();
    this.chunk("IEND", new Uint8Array(0));
    return new Blob(this.parts, { type: "image/png" });
  }
}

/** A zlib stream holding `data` in stored (uncompressed) blocks: for small payloads like an ICC profile. */
function zlibStored(data: Uint8Array): Uint8Array {
  const blocks = Math.max(1, Math.ceil(data.length / 65535));
  const out = new Uint8Array(2 + data.length + blocks * 5 + 4);
  out[0] = 0x78; out[1] = 0x01;
  let o = 2;
  for (let b = 0; b < blocks; b++) {
    const s = b * 65535, len = Math.min(65535, data.length - s);
    out[o++] = b === blocks - 1 ? 1 : 0;
    out[o++] = len & 255; out[o++] = len >> 8; out[o++] = ~len & 255; out[o++] = (~len >> 8) & 255;
    out.set(data.subarray(s, s + len), o); o += len;
  }
  let a = 1, bb = 0;
  for (let i = 0; i < data.length; i++) { a = (a + data[i]) % 65521; bb = (bb + a) % 65521; }
  const ad = ((bb << 16) | a) >>> 0;
  out[o++] = ad >>> 24; out[o++] = (ad >>> 16) & 255; out[o++] = (ad >>> 8) & 255; out[o++] = ad & 255;
  return out;
}

// ------------------------------------------------------------------ TIFF

/**
 * Baseline TIFF, RGB, 16 bits per channel (8 also works), little-endian,
 * 64-row strips, uncompressed or Adobe Deflate with horizontal differencing
 * (predictor 2). The ICC profile goes in tag 34675.
 */
export class TiffWriter {
  private parts: BlobPart[] = [];
  private offsets: number[] = [];
  private counts: number[] = [];
  private pos = 8;
  private carry: Uint8Array | null = null; // rows left over from the last push, short of a full TIFF strip
  private carryRows = 0;
  static readonly ROWS = 64;
  private rowBytes: number;
  private rowsDone = 0;

  constructor(readonly width: number, readonly height: number, readonly depth: 8 | 16, readonly compress: boolean, readonly tag: ColorTag = "srgb") {
    this.rowBytes = width * 3 * (depth / 8);
    this.parts.push(new Uint8Array(8)); // header, filled in at the end
  }

  async push(s: Strip) {
    const w = this.width, rb = this.rowBytes;
    // Convert to file bytes (LE samples, RGB)
    const bytes = new Uint8Array(s.rows * rb);
    if (this.depth === 16) {
      const src = s.data as Uint16Array;
      for (let i = 0; i < s.rows * w * 3; i++) { const v = src[i]; bytes[i * 2] = v & 255; bytes[i * 2 + 1] = v >> 8; }
    } else {
      const src = s.data as Uint8Array;
      for (let i = 0, j = 0; i < s.rows * w; i++, j += 3) { bytes[j] = src[i * 4]; bytes[j + 1] = src[i * 4 + 1]; bytes[j + 2] = src[i * 4 + 2]; }
    }
    let data = bytes, rows = s.rows;
    if (this.carry) {
      const m = new Uint8Array(this.carry.length + bytes.length);
      m.set(this.carry); m.set(bytes, this.carry.length);
      data = m; rows += this.carryRows; this.carry = null; this.carryRows = 0;
    }
    this.rowsDone += s.rows;
    let r = 0;
    const R = TiffWriter.ROWS;
    while (rows - r >= R || (this.rowsDone === this.height && r < rows)) {
      const n = Math.min(R, rows - r);
      await this.strip(data.subarray(r * rb, (r + n) * rb), n);
      r += n;
    }
    if (r < rows) { this.carry = data.slice(r * rb); this.carryRows = rows - r; }
  }

  private async strip(raw: Uint8Array, rows: number) {
    let out: Uint8Array = raw;
    if (this.compress) {
      const d = raw.slice(); // predictor 2: each sample minus the one to its left (per channel)
      if (this.depth === 16) {
        const v = new Uint16Array(d.buffer, d.byteOffset, d.length / 2), w3 = this.width * 3;
        for (let y = 0; y < rows; y++) for (let x = w3 - 1; x >= 3; x--) v[y * w3 + x] = (v[y * w3 + x] - v[y * w3 + x - 3]) & 0xffff;
      } else {
        const w3 = this.width * 3;
        for (let y = 0; y < rows; y++) for (let x = w3 - 1; x >= 3; x--) d[y * w3 + x] = (d[y * w3 + x] - d[y * w3 + x - 3]) & 255;
      }
      const z = new Zlib();
      await z.write(d); await z.close();
      let n = 0; for (const c of z.out) n += c.length;
      out = new Uint8Array(n); let o = 0; for (const c of z.out) { out.set(c, o); o += c.length; }
    }
    this.offsets.push(this.pos); this.counts.push(out.length);
    this.parts.push(out); this.pos += out.length;
    if (this.pos & 1) { this.parts.push(new Uint8Array(1)); this.pos++; } // word-align
  }

  async finish(): Promise<Blob> {
    if (this.rowsDone !== this.height) throw new Error(`TIFF: ${this.rowsDone} of ${this.height} rows written`);
    const icc = iccProfile(this.tag);
    const sw = new TextEncoder().encode("Kinora\0");
    type Entry = [tag: number, type: number, values: number[] | Uint8Array];
    const SHORT = 3, LONG = 4, RATIONAL = 5, ASCII = 2, UNDEF = 7;
    const n = this.offsets.length, b = this.depth;
    const entries: Entry[] = [
      [256, LONG, [this.width]], [257, LONG, [this.height]], [258, SHORT, [b, b, b]], [259, SHORT, [this.compress ? 8 : 1]],
      [262, SHORT, [2]], [273, LONG, this.offsets], [274, SHORT, [1]], [277, SHORT, [3]], [278, LONG, [TiffWriter.ROWS]],
      [279, LONG, this.counts], [282, RATIONAL, [300, 1]], [283, RATIONAL, [300, 1]], [284, SHORT, [1]], [296, SHORT, [2]],
      [305, ASCII, sw], ...(this.compress ? [[317, SHORT, [2]] as Entry] : []), [34675, UNDEF, icc],
    ];
    const size = (t: number) => (t === SHORT ? 2 : t === LONG ? 4 : t === RATIONAL ? 8 : 1);
    const ifdOff = this.pos;
    const ifdLen = 2 + entries.length * 12 + 4;
    let extra = ifdOff + ifdLen;
    const ifd = new Uint8Array(ifdLen), dv = new DataView(ifd.buffer);
    const extras: Uint8Array[] = [];
    dv.setUint16(0, entries.length, true);
    entries.forEach(([tag, type, vals], i) => {
      const count = type === RATIONAL ? vals.length / 2 : vals.length;
      const bytes = count * size(type);
      const e = 2 + i * 12;
      dv.setUint16(e, tag, true); dv.setUint16(e + 2, type, true); dv.setUint32(e + 4, count, true);
      const buf = new Uint8Array(bytes), bv = new DataView(buf.buffer);
      if (vals instanceof Uint8Array) buf.set(vals);
      else vals.forEach((v, k) => type === SHORT ? bv.setUint16(k * 2, v, true) : bv.setUint32(k * 4, v, true));
      if (bytes <= 4) ifd.set(buf, e + 8);
      else {
        dv.setUint32(e + 8, extra, true);
        const padded = new Uint8Array((bytes + 1) & ~1); padded.set(buf);
        extras.push(padded); extra += padded.length;
      }
    });
    dv.setUint32(ifdLen - 4, 0, true);
    const head = this.parts[0] as Uint8Array;
    head.set([0x49, 0x49, 42, 0]);
    new DataView(head.buffer).setUint32(4, ifdOff, true);
    void n;
    return new Blob([...this.parts, ifd, ...extras], { type: "image/tiff" });
  }
}
