/**
 * Minimal DNG / Apple ProRAW reader for the Lab.
 *
 * Reads the full-resolution raw image (LinearRaw, as ProRAW stores it, or a
 * Bayer CFA mosaic, demosaiced at full resolution with Malvar-He-Cutler or at
 * half resolution with 2x2 superpixels as a fast path), applies the file's linearization, black and white levels,
 * white balance and colour matrices, and returns scene-linear Rec.709 light.
 * No tone curve, sharpening or noise reduction is applied: the Lab's film
 * stocks develop the image instead of the camera's processing.
 *
 * Supported: uncompressed (1), lossless JPEG (7) and Deflate (8) strips or
 * tiles, 8-16 bit. Not supported: JPEG XL compressed ProRAW (52546) and lossy
 * DNG (34892), which need codecs browsers don't expose.
 */

type Vec3 = [number, number, number];
type M3 = number[][];

export const isDng = (f: Blob & { name?: string }) =>
  /\.dng$/i.test(f.name ?? "") || /dng/i.test(f.type);

export class DngError extends Error {}

// ---------------------------------------------------------------- TIFF
interface Ifd { tags: Map<number, number[]>; sub: Ifd[] }

function readIfds(dv: DataView, le: boolean, offset: number, depth = 0, seen = new Set<number>()): Ifd[] {
  const out: Ifd[] = [];
  while (offset && offset < dv.byteLength && !seen.has(offset) && depth < 4) {
    seen.add(offset);
    const n = dv.getUint16(offset, le);
    const tags = new Map<number, number[]>();
    for (let i = 0; i < n; i++) {
      const e = offset + 2 + i * 12;
      const tag = dv.getUint16(e, le), type = dv.getUint16(e + 2, le), count = dv.getUint32(e + 4, le);
      const size = [0, 1, 1, 2, 4, 8, 1, 1, 2, 4, 8, 4, 8, 4][type] ?? 1;
      if (count > 50_000_000) continue;
      const at = size * count <= 4 ? e + 8 : dv.getUint32(e + 8, le);
      if (at + size * count > dv.byteLength) continue;
      const vals: number[] = [];
      for (let k = 0; k < count; k++) {
        const p = at + k * size;
        switch (type) {
          case 1: case 2: case 7: vals.push(dv.getUint8(p)); break;
          case 6: vals.push(dv.getInt8(p)); break;
          case 3: vals.push(dv.getUint16(p, le)); break;
          case 8: vals.push(dv.getInt16(p, le)); break;
          case 4: case 13: vals.push(dv.getUint32(p, le)); break;
          case 9: vals.push(dv.getInt32(p, le)); break;
          case 5: vals.push(dv.getUint32(p, le) / (dv.getUint32(p + 4, le) || 1)); break;
          case 10: vals.push(dv.getInt32(p, le) / (dv.getInt32(p + 4, le) || 1)); break;
          case 11: vals.push(dv.getFloat32(p, le)); break;
          case 12: vals.push(dv.getFloat64(p, le)); break;
          default: vals.push(dv.getUint8(p));
        }
      }
      tags.set(tag, vals);
    }
    const sub = (tags.get(330) ?? []).flatMap(o => readIfds(dv, le, o, depth + 1, seen));
    out.push({ tags, sub });
    offset = dv.getUint32(offset + 2 + n * 12, le);
  }
  return out;
}

const all = (ifds: Ifd[]): Ifd[] => ifds.flatMap(i => [i, ...all(i.sub)]);
const T = {
  width: 256, height: 257, bits: 258, compression: 259, photometric: 262, stripOffsets: 273, orientation: 274,
  spp: 277, rowsPerStrip: 278, stripBytes: 279, planar: 284, predictor: 317, tileW: 322, tileH: 323, tileOffsets: 324,
  tileBytes: 325, subfile: 254, sampleFormat: 339, cfaDim: 33421, cfaPattern: 33422, linearization: 50712, blackDim: 50713,
  black: 50714, white: 50717, cm1: 50721, cm2: 50722, neutral: 50728, baselineExposure: 50730, illum1: 50778, illum2: 50779,
  fm1: 50964, fm2: 50965, cropOrigin: 50719, cropSize: 50720, asShotXY: 50729, cc1: 50723, cc2: 50724,
  analogBalance: 50727, activeArea: 50829, opcodes1: 51008, opcodes2: 51009, blackDeltaH: 50715, blackDeltaV: 50716,
} as const;

// ---------------------------------------------------------------- lossless JPEG (ITU T.81, process 14)
interface Huff { lut: Uint32Array }

function ljpegDecode(buf: Uint8Array): { w: number; h: number; comps: number; data: Uint16Array } {
  let p = 2, w = 0, h = 0, comps = 0, precision = 16, pred = 1, pt = 0;
  const tables: Huff[] = [], compTable: number[] = [];
  let restart = 0;
  if (buf[0] !== 0xff || buf[1] !== 0xd8) throw new DngError("This raw file's image data is damaged (no JPEG start).");
  for (;;) {
    if (p + 4 > buf.length) throw new DngError("This raw file's image data ended early.");
    if (buf[p] !== 0xff) { p++; continue; }
    const marker = buf[p + 1]; p += 2;
    if (marker === 0xd8 || (marker >= 0xd0 && marker <= 0xd7) || marker === 0x01 || marker === 0xff) continue;
    const len = (buf[p] << 8) | buf[p + 1];
    const seg = p + 2, end = p + len;
    if (marker === 0xc4) {
      let q = seg;
      while (q < end) {
        const id = buf[q] & 15; const counts = buf.subarray(q + 1, q + 17); q += 17;
        // 16-bit lookup: entry = (length << 8 | symbol) + 1 for every code prefix
        const lut = new Uint32Array(65536);
        let code = 0;
        for (let l = 1; l <= 16; l++) {
          for (let k = 0; k < counts[l - 1]; k++) {
            const sym = buf[q++], lo = code << (16 - l), n = 1 << (16 - l);
            if (lo + n <= 65536) lut.fill(((l << 8) | sym) + 1, lo, lo + n);
            code++;
          }
          code <<= 1;
        }
        tables[id] = { lut };
      }
    } else if (marker === 0xc3) {
      precision = buf[seg]; h = (buf[seg + 1] << 8) | buf[seg + 2]; w = (buf[seg + 3] << 8) | buf[seg + 4]; comps = buf[seg + 5];
    } else if (marker === 0xc0 || marker === 0xc1 || marker === 0xc2) {
      throw new DngError("This raw file uses lossy JPEG compression, which Kinora can't read yet.");
    } else if (marker === 0xdd) {
      restart = (buf[seg] << 8) | buf[seg + 1];
    } else if (marker === 0xda) {
      const ns = buf[seg];
      for (let k = 0; k < ns; k++) compTable[k] = buf[seg + 2 + k * 2] >> 4;
      pred = buf[seg + 1 + ns * 2]; pt = buf[seg + 3 + ns * 2] & 15;
      p = end;
      break;
    }
    p = end;
  }
  if (!w || !h || !comps) throw new DngError("This raw file's image header is missing.");

  // Bit reader over entropy-coded data (skips 0xFF00 stuffing, stops at markers)
  let bitBuf = 0, bitCnt = 0;
  const fill = () => {
    while (bitCnt <= 24) {
      let b = 0;
      if (p < buf.length) {
        b = buf[p];
        if (b === 0xff) { const n = buf[p + 1]; if (n === 0) p += 2; else b = 0; /* marker: feed zeros */ if (n !== 0) { bitBuf = (bitBuf << 8) >>> 0; bitCnt += 8; continue; } }
        else p++;
      }
      bitBuf = ((bitBuf << 8) | b) >>> 0; bitCnt += 8;
    }
  };
  const bits = (n: number) => { if (!n) return 0; fill(); const v = (bitBuf >>> (bitCnt - n)) & ((1 << n) - 1); bitCnt -= n; return v; };
  const decodeHuff = (t: Huff) => {
    fill();
    const e = t.lut[(bitBuf >>> (bitCnt - 16)) & 0xffff];
    if (!e) throw new DngError("This raw file's compressed data is damaged.");
    bitCnt -= (e - 1) >> 8;
    return (e - 1) & 0xff;
  };
  const diff = (t: Huff) => {
    const s = decodeHuff(t);
    if (s === 0) return 0;
    if (s === 16) return 32768;
    const v = bits(s);
    return v < 1 << (s - 1) ? v - (1 << s) + 1 : v;
  };

  const out = new Uint16Array(w * h * comps), row = w * comps, init = 1 << (precision - pt - 1);
  let mcus = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (restart && mcus && mcus % restart === 0) {
        // Restart: realign to the next marker and reset prediction
        bitCnt = 0; bitBuf = 0;
        while (p < buf.length && !(buf[p] === 0xff && buf[p + 1] >= 0xd0 && buf[p + 1] <= 0xd7)) p++;
        p += 2;
      }
      // First sample of the image or of a restart interval starts from the default value
      const fresh = mcus === 0 || (restart > 0 && mcus % restart === 0);
      for (let c = 0; c < comps; c++) {
        const i = y * row + x * comps + c;
        let px: number;
        if (fresh) px = init;
        else if (y === 0) px = out[i - comps];
        else if (x === 0) px = out[i - row];
        else {
          const a = out[i - comps], b = out[i - row], cc = out[i - row - comps];
          px = pred === 1 ? a : pred === 2 ? b : pred === 3 ? cc : pred === 4 ? a + b - cc : pred === 5 ? a + ((b - cc) >> 1) : pred === 6 ? b + ((a - cc) >> 1) : (a + b) >> 1;
        }
        out[i] = (px + diff(tables[compTable[c]] ?? tables[0])) & 0xffff;
      }
      mcus++;
    }
  }
  if (pt) for (let i = 0; i < out.length; i++) out[i] <<= pt;
  return { w, h, comps, data: out };
}

async function inflate(data: Uint8Array): Promise<Uint8Array> {
  const ds = new DecompressionStream("deflate");
  const stream = new Blob([data]).stream().pipeThrough(ds);
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

// ---------------------------------------------------------------- colour
const mul = (a: M3, b: M3): M3 => a.map(r => b[0].map((_, j) => r.reduce((s, v, k) => s + v * b[k][j], 0)));
const mv = (m: M3, v: Vec3): Vec3 => m.map(r => r[0] * v[0] + r[1] * v[1] + r[2] * v[2]) as Vec3;
function inv(m: M3): M3 {
  const [[a, b, c], [d, e, f], [g, h, i]] = m;
  const A = e * i - f * h, B = -(d * i - f * g), C = d * h - e * g, det = a * A + b * B + c * C;
  if (Math.abs(det) < 1e-12) throw new DngError("This raw file's colour data is invalid.");
  return [[A / det, -(b * i - c * h) / det, (b * f - c * e) / det], [B / det, (a * i - c * g) / det, -(a * f - c * d) / det], [C / det, -(a * h - b * g) / det, (a * e - b * d) / det]];
}
const m3 = (v: number[]): M3 => [v.slice(0, 3), v.slice(3, 6), v.slice(6, 9)];
const BRADFORD: M3 = [[0.8951, 0.2664, -0.1614], [-0.7502, 1.7135, 0.0367], [0.0389, -0.0685, 1.0296]];
const D50: Vec3 = [0.96422, 1, 0.82521], D65: Vec3 = [0.95047, 1, 1.08883];
const XYZ_TO_709: M3 = [[3.2404542, -1.5371385, -0.4985314], [-0.969266, 1.8760108, 0.041556], [0.0556434, -0.2040259, 1.0572252]];
function adapt(from: Vec3, to: Vec3): M3 {
  const a = mv(BRADFORD, from), b = mv(BRADFORD, to);
  return mul(inv(BRADFORD), mul([[b[0] / a[0], 0, 0], [0, b[1] / a[1], 0], [0, 0, b[2] / a[2]]], BRADFORD));
}

const diag = (v: number[]): M3 => [[v[0], 0, 0], [0, v[1], 0], [0, 0, v[2]]];
const I3: M3 = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];

/**
 * Camera (white level normalised) to linear Rec.709, white balanced to D65,
 * following the DNG spec's colour chain: XYZ->camera = AnalogBalance ×
 * CameraCalibration × ColorMatrix, and with a ForwardMatrix
 * CameraToXYZ(D50) = FM × inverse(diag(ReferenceNeutral)) × inverse(AB × CC).
 * The calibration set nearest daylight (D65) is used when two are given.
 */
function cameraMatrix(t: Map<number, number[]>, chans: number): M3 {
  if (chans !== 3) throw new DngError("This raw file has an unusual colour layout Kinora can't read.");
  const ill1 = t.get(T.illum1)?.[0], ill2 = t.get(T.illum2)?.[0];
  const daylight = (i?: number) => i === 21 || i === 20 || i === 22 || i === 23 || i === 1 || i === 4 || i === 9 || i === 10;
  const use2 = !!t.get(T.cm2) && daylight(ill2) && !daylight(ill1);
  const cm = (use2 ? t.get(T.cm2) : t.get(T.cm1) ?? t.get(T.cm2));
  const ccv = use2 ? t.get(T.cc2) : t.get(T.cc1);
  const fm = use2 ? t.get(T.fm2) ?? t.get(T.fm1) : t.get(T.fm1) ?? t.get(T.fm2);
  const AB = t.get(T.analogBalance)?.length === 3 ? diag(t.get(T.analogBalance)!) : I3;
  const CC = ccv && ccv.length >= 9 ? m3(ccv) : I3;
  const ABCC = mul(AB, CC);
  if (!cm || cm.length < 9) return I3; // no colour data: treat as linear Rec.709
  const xyzToCam = mul(ABCC, m3(cm));

  // Camera neutral: AsShotNeutral, or derived from AsShotWhiteXY, else daylight
  let neutral = t.get(T.neutral)?.slice(0, 3) as Vec3 | undefined;
  if (!neutral || neutral.length < 3) {
    const xy = t.get(T.asShotXY);
    const [x, y] = xy && xy.length >= 2 ? xy : [0.3127, 0.329];
    neutral = mv(xyzToCam, [x / y, 1, (1 - x - y) / y]);
  }
  const ng = neutral[1] || 1;
  neutral = neutral.map(v => Math.max(1e-6, v / ng)) as Vec3;

  if (fm && fm.length >= 9) {
    const refNeutral = mv(inv(ABCC), neutral);
    const camToXyzD50 = mul(m3(fm), mul(inv(diag(refNeutral)), inv(ABCC)));
    return mul(XYZ_TO_709, mul(adapt(D50, D65), camToXyzD50));
  }
  const camToXyz = inv(xyzToCam);
  const white = mv(camToXyz, neutral);
  const k = 1 / white[1];
  return mul(XYZ_TO_709, mul(adapt(white.map(v => v * k) as Vec3, D65), camToXyz.map(r => r.map(v => v * k))));
}

// ---------------------------------------------------------------- opcodes (DNG OpcodeList, big-endian)
interface GainMap {
  top: number; left: number; bottom: number; right: number; plane: number; planes: number;
  rowPitch: number; colPitch: number; ptsV: number; ptsH: number;
  spV: number; spH: number; orV: number; orH: number; mapPlanes: number; gains: Float32Array;
}

/** Parse GainMap opcodes (id 9); other opcodes are skipped by their declared size. */
function parseGainMaps(bytes: number[] | undefined): GainMap[] {
  if (!bytes || bytes.length < 4) return [];
  const u8 = Uint8Array.from(bytes), dv = new DataView(u8.buffer);
  const out: GainMap[] = [];
  let p = 0;
  const n = dv.getUint32(p); p += 4;
  for (let k = 0; k < n && p + 16 <= u8.length; k++) {
    const id = dv.getUint32(p), size = dv.getUint32(p + 12); p += 16;
    const end = p + size;
    if (id === 9 && size >= 76) {
      const g = (o: number) => dv.getUint32(p + o), f = (o: number) => dv.getFloat64(p + o);
      const ptsV = g(32), ptsH = g(36), mapPlanes = g(72);
      const count = ptsV * ptsH * mapPlanes;
      if (76 + count * 4 <= size) {
        const gains = new Float32Array(count);
        for (let i = 0; i < count; i++) gains[i] = dv.getFloat32(p + 76 + i * 4);
        out.push({ top: g(0), left: g(4), bottom: g(8), right: g(12), plane: g(16), planes: g(20), rowPitch: g(24) || 1, colPitch: g(28) || 1,
          ptsV, ptsH, spV: f(40), spH: f(48), orV: f(56), orH: f(64), mapPlanes, gains });
      }
    }
    p = end;
  }
  return out;
}

/** Gain at a raw pixel (bilinear in the map), multiplied over every map covering it. */
function gainAt(maps: GainMap[], x: number, y: number, c: number, areaW: number, areaH: number): number {
  let gain = 1;
  for (const m of maps) {
    if (y < m.top || y >= m.bottom || x < m.left || x >= m.right) continue;
    if ((y - m.top) % m.rowPitch || (x - m.left) % m.colPitch) continue;
    if (c < m.plane || c >= m.plane + m.planes) continue;
    const mp = Math.min(c - m.plane, m.mapPlanes - 1);
    const fv = Math.min(m.ptsV - 1, Math.max(0, ((y / areaH) - m.orV) / (m.spV || 1)));
    const fh = Math.min(m.ptsH - 1, Math.max(0, ((x / areaW) - m.orH) / (m.spH || 1)));
    const v0 = Math.floor(fv), h0 = Math.floor(fh), v1 = Math.min(m.ptsV - 1, v0 + 1), h1 = Math.min(m.ptsH - 1, h0 + 1);
    const tv = fv - v0, th = fh - h0;
    const at = (v: number, h: number) => m.gains[(v * m.ptsH + h) * m.mapPlanes + mp];
    gain *= (at(v0, h0) * (1 - th) + at(v0, h1) * th) * (1 - tv) + (at(v1, h0) * (1 - th) + at(v1, h1) * th) * tv;
  }
  return gain;
}

/** gainAt for a whole row of one plane: out[x] = product of every covering map's gain (1 elsewhere). */
function rowGains(maps: GainMap[], y: number, c: number, areaW: number, areaH: number, out: Float64Array) {
  out.fill(1);
  for (const m of maps) {
    if (y < m.top || y >= m.bottom || (y - m.top) % m.rowPitch) continue;
    if (c < m.plane || c >= m.plane + m.planes) continue;
    const mp = Math.min(c - m.plane, m.mapPlanes - 1);
    const fv = Math.min(m.ptsV - 1, Math.max(0, ((y / areaH) - m.orV) / (m.spV || 1)));
    const v0 = Math.floor(fv), v1 = Math.min(m.ptsV - 1, v0 + 1), tv = fv - v0;
    const at = (v: number, h: number) => m.gains[(v * m.ptsH + h) * m.mapPlanes + mp];
    for (let x = m.left; x < Math.min(m.right, out.length); x += m.colPitch) {
      const fh = Math.min(m.ptsH - 1, Math.max(0, ((x / areaW) - m.orH) / (m.spH || 1)));
      const h0 = Math.floor(fh), h1 = Math.min(m.ptsH - 1, h0 + 1), th = fh - h0;
      out[x] *= (at(v0, h0) * (1 - th) + at(v0, h1) * th) * (1 - tv) + (at(v1, h0) * (1 - th) + at(v1, h1) * th) * tv;
    }
  }
}

// ---------------------------------------------------------------- decode
export interface DecodedRaw {
  width: number; height: number;
  /** Encoded 8-bit sRGB RGBA of scene light scaled by 1/gain (headroom for highlights). */
  rgba: Uint8ClampedArray;
  /** Multiply decoded linear light by this to restore scene exposure. */
  gain: number;
  orientation: number;
}

const HEADROOM = 4; // keep two stops above diffuse white

export interface DecodeOptions {
  /** "full" (default): full-resolution demosaic when it fits maxPixels. "half": fast 2x2 superpixels. */
  demosaic?: "full" | "half";
}

export async function decodeDng(file: Blob, maxPixels = 25_000_000, opts: DecodeOptions = {}): Promise<DecodedRaw> {
  const ab = await file.arrayBuffer();
  const dv = new DataView(ab), bytes = new Uint8Array(ab);
  const bo = dv.getUint16(0);
  if (bo !== 0x4949 && bo !== 0x4d4d) throw new DngError("This isn't a DNG file.");
  const le = bo === 0x4949;
  if (dv.getUint16(2, le) !== 42) throw new DngError("This isn't a DNG file.");
  const top = readIfds(dv, le, dv.getUint32(4, le));
  const ifds = all(top);
  const root = top[0]?.tags ?? new Map<number, number[]>();
  const raw = ifds.find(i => (i.tags.get(T.subfile)?.[0] ?? 0) === 0 && [32803, 34892].includes(i.tags.get(T.photometric)?.[0] ?? 0))
    ?? ifds.find(i => (i.tags.get(T.subfile)?.[0] ?? 0) === 0);
  if (!raw) throw new DngError("No full-resolution image was found in this DNG.");
  const t = raw.tags, g = (k: number, d = 0) => t.get(k)?.[0] ?? root.get(k)?.[0] ?? d;
  const comp = g(T.compression, 1), photo = g(T.photometric);
  if (comp === 52546) throw new DngError("This ProRAW file is compressed with JPEG XL, which browsers can't decode yet. On iPhone, set Settings › Camera › Formats › ProRAW to “Most Compatible” if offered, or export the photo as a 16-bit TIFF and import that.");
  if (comp === 34892) throw new DngError("This is a lossy DNG, which Kinora can't read yet. Export a full-quality DNG or a 16-bit TIFF instead.");
  if (![1, 7, 8].includes(comp)) throw new DngError(`This DNG uses a compression Kinora can't read (type ${comp}).`);
  if (photo !== 34892 && photo !== 32803) throw new DngError("This DNG's image layout isn't supported.");

  const W = g(T.width), H = g(T.height), spp = g(T.spp, 1), bps = g(T.bits, 16);
  const tiled = t.has(T.tileOffsets);
  const tw = tiled ? g(T.tileW) : W, th = tiled ? g(T.tileH) : g(T.rowsPerStrip, H);
  const offsets = t.get(tiled ? T.tileOffsets : T.stripOffsets) ?? [], counts = t.get(tiled ? T.tileBytes : T.stripBytes) ?? [];
  const across = Math.ceil(W / tw);
  const cfa = photo === 32803;
  if (cfa && spp !== 1) throw new DngError("This DNG's mosaic layout isn't supported.");
  if (!cfa && spp < 3) throw new DngError("This DNG's colour layout isn't supported.");

  // Raw samples, full frame, channel-interleaved
  const samples = new Uint16Array(W * H * spp);
  for (let k = 0; k < offsets.length; k++) {
    const chunk = bytes.subarray(offsets[k], offsets[k] + counts[k]);
    const x0 = (k % across) * tw, y0 = Math.floor(k / across) * th;
    let vals: Uint16Array, cw = tw, ch = th, cc = spp;
    if (comp === 7) {
      const j = ljpegDecode(chunk);
      // The JPEG frame need not match the tile's shape: writers pack two raw
      // columns per component group (w/2 × 2 comps) or two raw rows per JPEG
      // row (2w × h/2, as DJI does). The samples are always the tile's pixels
      // in raster order, so read them as a stream at the tile's own width.
      const n = j.w * j.h * j.comps, rowLen = (tiled ? tw : W) * spp;
      cc = spp; vals = j.data;
      if (n % rowLen === 0) { cw = rowLen / spp; ch = n / rowLen; }
      else { cw = (j.w * j.comps) / spp; ch = j.h; }
    } else {
      const src = comp === 8 ? await inflate(chunk) : chunk;
      const n = Math.min(cw * ch * cc, Math.floor((src.length * 8) / bps));
      vals = new Uint16Array(cw * ch * cc);
      if (bps === 16) { const d2 = new DataView(src.buffer, src.byteOffset, src.byteLength); for (let i = 0; i < n; i++) vals[i] = d2.getUint16(i * 2, le); }
      else if (bps === 8) vals.set(src.subarray(0, n));
      else { let bit = 0; for (let i = 0; i < n; i++) { let v = 0; for (let b = 0; b < bps; b++, bit++) v = (v << 1) | ((src[bit >> 3] >> (7 - (bit & 7))) & 1); vals[i] = v; } }
      if (g(T.predictor, 1) === 2) for (let y = 0; y < ch; y++) for (let x = 1; x < cw; x++) for (let c = 0; c < cc; c++) { const i = (y * cw + x) * cc + c; vals[i] = (vals[i] + vals[i - cc]) & 0xffff; }
    }
    // Copy whole rows (clipped to the frame) into place
    const rowW = Math.min(cw, W - x0) * cc;
    for (let y = 0; y < ch && y0 + y < H; y++) {
      const from = y * cw * cc;
      if (from + rowW > vals.length) break;
      samples.set(vals.subarray(from, from + rowW), ((y0 + y) * W + x0) * spp);
    }
  }

  // Valid image area: ActiveArea (top, left, bottom, right) then DefaultCrop
  // (origin x, y and size w, h, relative to the active area). Masked columns
  // outside it (e.g. on Leica sensors) would otherwise show as coloured bars.
  const aa = t.get(T.activeArea);
  const aTop = aa && aa.length >= 4 ? aa[0] : 0, aLeft = aa && aa.length >= 4 ? aa[1] : 0;
  const aBottom = aa && aa.length >= 4 ? Math.min(H, aa[2]) : H, aRight = aa && aa.length >= 4 ? Math.min(W, aa[3]) : W;
  const areaW = aRight - aLeft, areaH = aBottom - aTop;
  const co = t.get(T.cropOrigin), cs = t.get(T.cropSize);
  let cx0 = Math.round(co?.[0] ?? 0), cy0 = Math.round(co?.[1] ?? 0);
  let cw0 = Math.round(cs?.[0] ?? areaW), ch0 = Math.round(cs?.[1] ?? areaH);
  if (cx0 < 0 || cy0 < 0 || cx0 + cw0 > areaW || cy0 + ch0 > areaH) { cx0 = 0; cy0 = 0; cw0 = areaW; ch0 = areaH; }

  // Linearization, black and white levels (relative to the active area)
  const lin = t.get(T.linearization);
  const blackDim = t.get(T.blackDim) ?? [1, 1], blacks = t.get(T.black) ?? [0];
  const dH = t.get(T.blackDeltaH), dV = t.get(T.blackDeltaV);
  const whites = t.get(T.white) ?? [(1 << bps) - 1];
  const nb = blackDim[0] * blackDim[1];
  const perPlane = blacks.length >= nb * spp;
  // Lens-shading gain maps (OpcodeList2, applied to linear values) and any in list 1
  const gainMaps = [...parseGainMaps(t.get(T.opcodes1)), ...parseGainMaps(t.get(T.opcodes2))];
  const level = (v: number, x: number, y: number, c: number) => {
    if (lin) v = lin[Math.min(lin.length - 1, v)];
    const ax = x - aLeft, ay = y - aTop;
    const bi = ((ay % blackDim[0]) * blackDim[1] + (ax % blackDim[1])) * (perPlane ? spp : 1) + (perPlane ? c : 0);
    let b = blacks[bi % blacks.length] ?? 0;
    if (dH && dH.length > ax) b += dH[ax];
    if (dV && dV.length > ay) b += dV[ay];
    const w = whites[c % whites.length];
    let out = (v - b) / Math.max(1, w - b);
    if (gainMaps.length) out *= gainAt(gainMaps, ax, ay, c, areaW, areaH);
    return out;
  };

  const M = cameraMatrix(t.size ? new Map([...root, ...t]) : root, 3);
  const ev = 2 ** (root.get(T.baselineExposure)?.[0] ?? t.get(T.baselineExposure)?.[0] ?? 0);

  // CFA demosaic. Full resolution uses Malvar-He-Cutler (gradient-corrected
  // bilinear) when the frame fits the pixel budget; otherwise, or when the
  // fast path is asked for, 2x2 superpixels give a half-resolution image.
  // LinearRaw is already RGB. The CFA pattern is defined from the active
  // area's origin.
  let ox0 = aLeft + cx0, oy0 = aTop + cy0, cropW = cw0, cropH = ch0;
  let outW = cropW, outH = cropH, step = 1;
  let cfaAt: ((x: number, y: number) => number) | null = null;
  let full = false;
  if (cfa) {
    const dim = t.get(T.cfaDim) ?? [2, 2], pat = t.get(T.cfaPattern) ?? [0, 1, 1, 2];
    if (dim[0] !== 2 || dim[1] !== 2) throw new DngError("This DNG's colour filter layout isn't supported (only 2×2 Bayer).");
    cfaAt = (x, y) => pat[((y - aTop) & 1) * 2 + ((x - aLeft) & 1)];
    full = opts.demosaic !== "half" && cropW * cropH <= maxPixels && pat.every((c, i) => c === [0, 1, 1, 2][i] || c === [2, 1, 1, 0][i] || c === [1, 0, 2, 1][i] || c === [1, 2, 0, 1][i]);
    if (!full) {
      if ((ox0 - aLeft) & 1) { ox0++; cropW--; }
      if ((oy0 - aTop) & 1) { oy0++; cropH--; }
      outW = cropW >> 1; outH = cropH >> 1;
    }
  }
  while ((outW / step) * (outH / step) > maxPixels) step++;
  const ow = Math.floor(outW / step), oh = Math.floor(outH / step);
  const enc = new Uint8Array(4097);
  for (let i = 0; i <= 4096; i++) { const v = i / 4096; enc[i] = Math.round(255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055)); }

  // Full-resolution path: levelled mosaic over the active area, then MHC.
  let mosaic: Float32Array | null = null, colour: Uint8Array | null = null;
  if (full) {
    mosaic = new Float32Array(areaW * areaH); colour = new Uint8Array(areaW * areaH);
    const w0 = whites[0];
    for (let y = 0; y < areaH; y++) {
      const Y = y + aTop, by = (y % blackDim[0]) * blackDim[1], dv0 = dV && dV.length > y ? dV[y] : 0;
      for (let x = 0; x < areaW; x++) {
        const X = x + aLeft, i = y * areaW + x;
        let v = samples[Y * W + X];
        if (lin) v = lin[Math.min(lin.length - 1, v)];
        const bi = (by + (x % blackDim[1])) * (perPlane ? spp : 1);
        const b = (blacks[bi % blacks.length] ?? 0) + dv0 + (dH && dH.length > x ? dH[x] : 0);
        mosaic[i] = (v - b) / Math.max(1, w0 - b);
        colour[i] = cfaAt!(X, Y);
      }
    }
    // Gain maps, applied map by map over the pixels each one covers
    for (const m of gainMaps) {
      if (m.plane > 0) continue;
      const hs: number[] = [], h0s: number[] = [], h1s: number[] = [];
      for (let x = m.left; x < Math.min(m.right, areaW); x += m.colPitch) {
        const fh = Math.min(m.ptsH - 1, Math.max(0, ((x / areaW) - m.orH) / (m.spH || 1)));
        const h0 = Math.floor(fh); h0s.push(h0); h1s.push(Math.min(m.ptsH - 1, h0 + 1)); hs.push(fh - h0);
      }
      for (let y = m.top; y < Math.min(m.bottom, areaH); y += m.rowPitch) {
        const fv = Math.min(m.ptsV - 1, Math.max(0, ((y / areaH) - m.orV) / (m.spV || 1)));
        const v0 = Math.floor(fv), v1 = Math.min(m.ptsV - 1, v0 + 1), tv = fv - v0;
        const at = (v: number, h: number) => m.gains[(v * m.ptsH + h) * m.mapPlanes];
        for (let k = 0, x = m.left; k < hs.length; k++, x += m.colPitch) {
          const th = hs[k], a = h0s[k], b = h1s[k];
          mosaic[y * areaW + x] *= (at(v0, a) * (1 - th) + at(v0, b) * th) * (1 - tv) + (at(v1, a) * (1 - th) + at(v1, b) * th) * tv;
        }
      }
    }
  }
  // Mirror at the edges keeps the CFA phase (x and its reflection share parity).
  const rx = (x: number) => (x < 0 ? -x : x >= areaW ? 2 * areaW - 2 - x : x);
  const ry = (y: number) => (y < 0 ? -y : y >= areaH ? 2 * areaH - 2 - y : y);
  const camFull = (x: number, y: number, out: number[]) => {
    const m = mosaic!, w = areaW;
    const i = y * w + x;
    let l1, r1, u1, d1, l2, r2, u2, d2, ul, ur, dl, dr;
    if (x >= 2 && y >= 2 && x < areaW - 2 && y < areaH - 2) {
      l1 = m[i - 1]; r1 = m[i + 1]; u1 = m[i - w]; d1 = m[i + w];
      l2 = m[i - 2]; r2 = m[i + 2]; u2 = m[i - 2 * w]; d2 = m[i + 2 * w];
      ul = m[i - w - 1]; ur = m[i - w + 1]; dl = m[i + w - 1]; dr = m[i + w + 1];
    } else {
      const at = (dx: number, dy: number) => m[ry(y + dy) * w + rx(x + dx)];
      l1 = at(-1, 0); r1 = at(1, 0); u1 = at(0, -1); d1 = at(0, 1);
      l2 = at(-2, 0); r2 = at(2, 0); u2 = at(0, -2); d2 = at(0, 2);
      ul = at(-1, -1); ur = at(1, -1); dl = at(-1, 1); dr = at(1, 1);
    }
    const c = colour![i], C = m[i];
    const cross1 = l1 + r1 + u1 + d1, cross2 = l2 + r2 + u2 + d2, diag1 = ul + ur + dl + dr;
    if (c === 1) {
      // Green site: which of R/B sits left-right of it
      const hc = colour![y * w + rx(x + 1)];
      const h2 = l2 + r2, v2 = u2 + d2;
      const horiz = (5 * C + 4 * (l1 + r1) - h2 - diag1 + 0.5 * v2) / 8;
      const vert = (5 * C + 4 * (u1 + d1) - v2 - diag1 + 0.5 * h2) / 8;
      out[1] = C;
      out[hc] = horiz; out[2 - hc] = vert;
    } else {
      out[c] = C;
      out[1] = (4 * C + 2 * cross1 - cross2) / 8;
      out[2 - c] = (6 * C + 2 * diag1 - 1.5 * cross2) / 8;
    }
    for (let k = 0; k < 3; k++) if (out[k] < 0) out[k] = 0;
  };
  const tmp = [0, 0, 0];

  // Scene-linear camera RGB -> linear Rec.709 for one output pixel
  const pixel = (ox: number, oy: number): Vec3 => {
    const cam: Vec3 = [0, 0, 0]; let n = 0;
    for (let sy = 0; sy < step; sy++) for (let sx = 0; sx < step; sx++) {
      const X = ox0 + (ox * step + sx) * (cfa && !full ? 2 : 1), Y = oy0 + (oy * step + sy) * (cfa && !full ? 2 : 1);
      if (full) {
        camFull(X - aLeft, Y - aTop, tmp);
        cam[0] += tmp[0]; cam[1] += tmp[1]; cam[2] += tmp[2];
      } else if (cfa) {
        const cnt = [0, 0, 0], acc = [0, 0, 0];
        for (let dy = 0; dy < 2; dy++) for (let dx = 0; dx < 2; dx++) {
          const c = cfaAt!(X + dx, Y + dy); if (c > 2) continue;
          acc[c] += level(samples[(Y + dy) * W + X + dx], X + dx, Y + dy, 0); cnt[c]++;
        }
        for (let c = 0; c < 3; c++) cam[c] += cnt[c] ? acc[c] / cnt[c] : 0;
      } else {
        const i = (Y * W + X) * spp;
        for (let c = 0; c < 3; c++) cam[c] += level(samples[i + c], X, Y, c);
      }
      n++;
    }
    return mv(M, [cam[0] / n, cam[1] / n, cam[2] / n]);
  };

  // Auto exposure, like a camera meter: RAW files are exposed to protect
  // highlights and often sit 1-3 stops under. Put the scene's log-average
  // brightness near mid grey, without pushing the brightest 1% more than two
  // stops past white (the film looks roll those off). Applied before 8-bit
  // encoding so lifted shadows keep their precision.
  const auto = meter(pixel, ow, oh, ev);
  const k = (ev * auto) / HEADROOM;
  const rgba = new Uint8ClampedArray(ow * oh * 4);
  const q = (v: number) => enc[v <= 0 ? 0 : v >= 1 ? 4096 : Math.round(v * 4096)];
  if (full) {
    // Allocation-free loop for the full-resolution path
    const [m0, m1, m2] = M.map(r => r.map(v => v * k));
    for (let oy = 0; oy < oh; oy++) for (let ox = 0; ox < ow; ox++) {
      camFull(ox0 - aLeft + ox, oy0 - aTop + oy, tmp);
      const o = (oy * ow + ox) * 4, r = tmp[0], g = tmp[1], b = tmp[2];
      rgba[o] = q(m0[0] * r + m0[1] * g + m0[2] * b);
      rgba[o + 1] = q(m1[0] * r + m1[1] * g + m1[2] * b);
      rgba[o + 2] = q(m2[0] * r + m2[1] * g + m2[2] * b);
      rgba[o + 3] = 255;
    }
  } else if (!cfa) {
    // LinearRaw: level row by row (gain maps evaluated once per row), averaging step x step blocks
    const [m0, m1, m2] = M.map(r => r.map(v => v * k));
    const rows = [0, 1, 2].map(() => new Float64Array(areaW));
    const acc = new Float64Array(ow * 3), n = step * step;
    for (let oy = 0; oy < oh; oy++) {
      acc.fill(0);
      for (let sy = 0; sy < step; sy++) {
        const Y = oy0 + oy * step + sy, ay = Y - aTop;
        if (gainMaps.length) for (let c = 0; c < 3; c++) rowGains(gainMaps, ay, c, areaW, areaH, rows[c]);
        const by = (ay % blackDim[0]) * blackDim[1], dv0 = dV && dV.length > ay ? dV[ay] : 0;
        for (let ox = 0; ox < ow; ox++) for (let sx = 0; sx < step; sx++) {
          const X = ox0 + ox * step + sx, ax = X - aLeft, i = (Y * W + X) * spp;
          for (let c = 0; c < 3; c++) {
            let v = samples[i + c];
            if (lin) v = lin[Math.min(lin.length - 1, v)];
            const bi = (by + (ax % blackDim[1])) * (perPlane ? spp : 1) + (perPlane ? c : 0);
            let b = blacks[bi % blacks.length] ?? 0;
            if (dH && dH.length > ax) b += dH[ax];
            b += dv0;
            const w = whites[c % whites.length];
            let out = (v - b) / Math.max(1, w - b);
            if (gainMaps.length) out *= rows[c][ax];
            acc[ox * 3 + c] += out;
          }
        }
      }
      for (let ox = 0; ox < ow; ox++) {
        const o = (oy * ow + ox) * 4, r = acc[ox * 3] / n, g = acc[ox * 3 + 1] / n, bb = acc[ox * 3 + 2] / n;
        rgba[o] = q(m0[0] * r + m0[1] * g + m0[2] * bb);
        rgba[o + 1] = q(m1[0] * r + m1[1] * g + m1[2] * bb);
        rgba[o + 2] = q(m2[0] * r + m2[1] * g + m2[2] * bb);
        rgba[o + 3] = 255;
      }
    }
  } else for (let oy = 0; oy < oh; oy++) for (let ox = 0; ox < ow; ox++) {
    const rgb = pixel(ox, oy);
    const o = (oy * ow + ox) * 4;
    for (let c = 0; c < 3; c++) rgba[o + c] = q(rgb[c] * k);
    rgba[o + 3] = 255;
  }
  return { width: ow, height: oh, rgba, gain: HEADROOM, orientation: root.get(T.orientation)?.[0] ?? 1 };
}

/** Decode a DNG into a PNG the Lab can store and show, plus the exposure gain to restore. */
export async function dngToImage(file: Blob): Promise<{ blob: Blob; gain: number; width: number; height: number }> {
  const d = await decodeDng(file);
  const rot = d.orientation >= 5; // 5-8 swap axes
  const c = document.createElement("canvas");
  c.width = rot ? d.height : d.width; c.height = rot ? d.width : d.height;
  const ctx = c.getContext("2d")!;
  const tmp = document.createElement("canvas"); tmp.width = d.width; tmp.height = d.height;
  tmp.getContext("2d")!.putImageData(new ImageData(d.rgba, d.width, d.height), 0, 0);
  const W = d.width, H = d.height;
  // EXIF/TIFF orientation transforms
  const tf: Record<number, [number, number, number, number, number, number]> = {
    1: [1, 0, 0, 1, 0, 0], 2: [-1, 0, 0, 1, W, 0], 3: [-1, 0, 0, -1, W, H], 4: [1, 0, 0, -1, 0, H],
    5: [0, 1, 1, 0, 0, 0], 6: [0, 1, -1, 0, H, 0], 7: [0, -1, -1, 0, H, W], 8: [0, -1, 1, 0, 0, W],
  };
  ctx.setTransform(...(tf[d.orientation] ?? tf[1]));
  ctx.drawImage(tmp, 0, 0);
  const blob = await new Promise<Blob | null>(res => c.toBlob(res, "image/png"));
  if (!blob) throw new DngError("The raw photo couldn't be prepared.");
  return { blob, gain: d.gain, width: c.width, height: c.height };
}

/** Exposure multiplier that puts the scene's log-average luminance near mid grey. */
function meter(pixel: (x: number, y: number) => Vec3, w: number, h: number, ev: number): number {
  const stride = Math.max(1, Math.round(Math.sqrt((w * h) / 40000)));
  const ys: number[] = [];
  let logSum = 0;
  for (let y = 0; y < h; y += stride) for (let x = 0; x < w; x += stride) {
    const [r, g, b] = pixel(x, y);
    const Y = Math.max(1e-4, (0.2126 * r + 0.7152 * g + 0.0722 * b) * ev);
    ys.push(Y); logSum += Math.log(Y);
  }
  if (!ys.length) return 1;
  ys.sort((a, b) => a - b);
  const key = Math.exp(logSum / ys.length), p99 = ys[Math.floor(0.99 * (ys.length - 1))];
  let gain = 0.15 / key;
  gain = Math.min(gain, (0.9 * HEADROOM) / Math.max(p99, 1e-4)); // brightest 1% stays inside the stored range
  return Math.min(8, Math.max(0.5, gain));               // -1 to +3 stops
}
