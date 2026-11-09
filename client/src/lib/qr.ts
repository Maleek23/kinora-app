/**
 * A small QR code encoder (ISO/IEC 18004): byte mode, error correction level
 * M, versions 1–10 (up to 213 bytes), automatic mask choice. Written for
 * recipe links on recipe cards; no dependency.
 */

/** Per version (index 1–10), level M: [ecc codewords per block, [blocks, data codewords]...]. */
const M_BLOCKS: [number, [number, number][]][] = [
  [0, []],
  [10, [[1, 16]]], [16, [[1, 28]]], [26, [[1, 44]]], [18, [[2, 32]]], [24, [[2, 43]]],
  [16, [[4, 27]]], [18, [[4, 31]]], [22, [[2, 38], [2, 39]]], [22, [[3, 36], [2, 37]]], [26, [[4, 43], [1, 44]]],
];
const ALIGN: number[][] = [[], [], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34], [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50]];

// ---------------------------------------------------------------- GF(256) and Reed-Solomon
const EXP = new Uint8Array(512), LOG = new Uint8Array(256);
{
  let x = 1;
  for (let i = 0; i < 255; i++) { EXP[i] = x; LOG[x] = i; x <<= 1; if (x & 0x100) x ^= 0x11d; }
  for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255];
}
const gmul = (a: number, b: number) => (a && b ? EXP[LOG[a] + LOG[b]] : 0);

function rsGenerator(n: number): number[] {
  let g = [1];
  for (let i = 0; i < n; i++) {
    const next = new Array(g.length + 1).fill(0);
    for (let j = 0; j < g.length; j++) { next[j] ^= g[j]; next[j + 1] ^= gmul(g[j], EXP[i]); }
    g = next;
  }
  return g;
}
function rsRemainder(data: number[], n: number): number[] {
  const g = rsGenerator(n), r = new Array(n).fill(0);
  for (const d of data) {
    const f = d ^ r.shift()!;
    r.push(0);
    for (let j = 0; j < n; j++) r[j] ^= gmul(g[j + 1], f);
  }
  return r;
}

// ---------------------------------------------------------------- data
const dataCapacity = (v: number) => M_BLOCKS[v][1].reduce((s, [n, d]) => s + n * d, 0);

function encodeData(bytes: Uint8Array, v: number): number[] {
  const bits: number[] = [];
  const put = (val: number, len: number) => { for (let i = len - 1; i >= 0; i--) bits.push((val >>> i) & 1); };
  put(0b0100, 4); // byte mode
  put(bytes.length, v < 10 ? 8 : 16);
  for (const b of bytes) put(b, 8);
  const cap = dataCapacity(v) * 8;
  put(0, Math.min(4, cap - bits.length)); // terminator
  while (bits.length % 8) bits.push(0);
  const out: number[] = [];
  for (let i = 0; i < bits.length; i += 8) out.push(parseInt(bits.slice(i, i + 8).join(""), 2));
  for (let pad = 0xec; out.length < dataCapacity(v); pad ^= 0xec ^ 0x11) out.push(pad);
  return out;
}

function interleave(data: number[], v: number): number[] {
  const [ecc, groups] = M_BLOCKS[v];
  const blocks: number[][] = [];
  let k = 0;
  for (const [n, d] of groups) for (let i = 0; i < n; i++) { blocks.push(data.slice(k, k + d)); k += d; }
  const eccs = blocks.map(b => rsRemainder(b, ecc));
  const out: number[] = [];
  const maxD = Math.max(...blocks.map(b => b.length));
  for (let i = 0; i < maxD; i++) for (const b of blocks) if (i < b.length) out.push(b[i]);
  for (let i = 0; i < ecc; i++) for (const e of eccs) out.push(e[i]);
  return out;
}

// ---------------------------------------------------------------- matrix
type Grid = { size: number; mod: Uint8Array; fixed: Uint8Array };

function bch(value: number, poly: number, polyBits: number, dataBits: number): number {
  let v = value << (polyBits - 1);
  for (let i = dataBits + polyBits - 2; i >= polyBits - 1; i--) if (v & (1 << i)) v ^= poly << (i - polyBits + 1);
  return (value << (polyBits - 1)) | v;
}

function baseGrid(v: number): Grid {
  const size = 17 + 4 * v;
  const g: Grid = { size, mod: new Uint8Array(size * size), fixed: new Uint8Array(size * size) };
  const set = (x: number, y: number, on: boolean) => { if (x < 0 || y < 0 || x >= size || y >= size) return; g.mod[y * size + x] = on ? 1 : 0; g.fixed[y * size + x] = 1; };
  const finder = (cx: number, cy: number) => {
    for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
      const d = Math.max(Math.abs(dx), Math.abs(dy));
      set(cx + dx, cy + dy, d !== 2 && d !== 4);
    }
  };
  finder(3, 3); finder(size - 4, 3); finder(3, size - 4);
  for (let i = 8; i < size - 8; i++) { set(i, 6, i % 2 === 0); set(6, i, i % 2 === 0); }
  const al = ALIGN[v];
  for (const ay of al) for (const ax of al) {
    if ((ax === 6 && ay === 6) || (ax === 6 && ay === al[al.length - 1]) || (ax === al[al.length - 1] && ay === 6)) continue;
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) set(ax + dx, ay + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
  }
  // format areas reserved (written later), the dark module
  for (let i = 0; i < 9; i++) { set(8, i, false); set(i, 8, false); }
  for (let i = 0; i < 8; i++) { set(size - 1 - i, 8, false); set(8, size - 1 - i, false); }
  set(8, size - 8, true);
  if (v >= 7) {
    const bits = bch(v, 0x1f25, 13, 6);
    for (let i = 0; i < 18; i++) {
      const on = ((bits >> i) & 1) === 1, a = size - 11 + (i % 3), b = Math.floor(i / 3);
      set(a, b, on); set(b, a, on);
    }
  }
  return g;
}

function placeData(g: Grid, cw: number[]) {
  const { size } = g;
  let bit = 0;
  const total = cw.length * 8;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let vert = 0; vert < size; vert++) {
      for (let j = 0; j < 2; j++) {
        const x = right - j;
        const upward = ((right + 1) & 2) === 0;
        const y = upward ? size - 1 - vert : vert;
        const i = y * size + x;
        if (g.fixed[i]) continue;
        g.mod[i] = bit < total ? (cw[bit >> 3] >> (7 - (bit & 7))) & 1 : 0;
        bit++;
      }
    }
  }
}

const MASKS: ((x: number, y: number) => boolean)[] = [
  (x, y) => (x + y) % 2 === 0, (_x, y) => y % 2 === 0, x => x % 3 === 0, (x, y) => (x + y) % 3 === 0,
  (x, y) => (Math.floor(y / 2) + Math.floor(x / 3)) % 2 === 0, (x, y) => ((x * y) % 2) + ((x * y) % 3) === 0,
  (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0, (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0,
];

function applyMask(g: Grid, m: number): Uint8Array {
  const out = g.mod.slice(), { size } = g;
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const i = y * size + x;
    if (!g.fixed[i] && MASKS[m](x, y)) out[i] ^= 1;
  }
  // format info: level M (00) and the mask
  const bits = bch((0b00 << 3) | m, 0x537, 11, 5) ^ 0x5412;
  const at = (x: number, y: number, on: boolean) => { out[y * size + x] = on ? 1 : 0; };
  for (let i = 0; i < 15; i++) {
    const on = ((bits >> i) & 1) === 1;
    // around the top-left finder
    if (i < 6) at(8, i, on); else if (i < 8) at(8, i + 1, on); else if (i === 8) at(7, 8, on); else at(14 - i, 8, on);
    // split between the other two finders
    if (i < 8) at(size - 1 - i, 8, on); else at(8, size - 15 + i, on);
  }
  at(8, size - 8, true);
  return out;
}

function penalty(m: Uint8Array, size: number): number {
  let p = 0;
  const get = (x: number, y: number) => m[y * size + x];
  // rule 1: runs of 5+ in rows and columns; rule 3: finder-like patterns
  for (let dir = 0; dir < 2; dir++) {
    for (let a = 0; a < size; a++) {
      let run = 1;
      const line: number[] = [];
      for (let b = 0; b < size; b++) line.push(dir ? get(a, b) : get(b, a));
      for (let b = 1; b < size; b++) {
        if (line[b] === line[b - 1]) { run++; if (run === 5) p += 3; else if (run > 5) p++; } else run = 1;
      }
      const s = line.join("");
      for (const pat of ["10111010000", "00001011101"]) { let k = s.indexOf(pat); while (k >= 0) { p += 40; k = s.indexOf(pat, k + 1); } }
    }
  }
  // rule 2: 2×2 blocks
  for (let y = 0; y < size - 1; y++) for (let x = 0; x < size - 1; x++) {
    const c = get(x, y);
    if (c === get(x + 1, y) && c === get(x, y + 1) && c === get(x + 1, y + 1)) p += 3;
  }
  // rule 4: balance of dark modules
  let dark = 0; for (const v of m) dark += v;
  p += Math.floor(Math.abs((dark * 100) / (size * size) - 50) / 5) * 10;
  return p;
}

export interface QrCode { size: number; version: number; /** Row-major, 1 = dark. */ modules: Uint8Array }

/** Encode text (UTF-8) as a QR code. Throws when it doesn't fit in version 10 at level M (213 bytes). */
export function qrEncode(text: string): QrCode {
  const bytes = new TextEncoder().encode(text);
  let v = 1;
  while (v <= 10 && 4 + (v < 10 ? 8 : 16) + bytes.length * 8 > dataCapacity(v) * 8) v++;
  if (v > 10) throw new Error("Too long for a QR code here.");
  const g = baseGrid(v);
  placeData(g, interleave(encodeData(bytes, v), v));
  let best: Uint8Array | null = null, bestP = Infinity;
  for (let m = 0; m < 8; m++) {
    const masked = applyMask(g, m), pen = penalty(masked, g.size);
    if (pen < bestP) { bestP = pen; best = masked; }
  }
  return { size: g.size, version: v, modules: best! };
}

/** Draw a QR code (with its 4-module quiet zone) into a square at x, y. */
export function drawQr(ctx: CanvasRenderingContext2D, qr: QrCode, x: number, y: number, side: number, dark = "#131312", light = "#ffffff") {
  const n = qr.size + 8, cell = side / n;
  ctx.fillStyle = light; ctx.fillRect(x, y, side, side);
  ctx.fillStyle = dark;
  for (let r = 0; r < qr.size; r++) for (let c = 0; c < qr.size; c++) {
    if (!qr.modules[r * qr.size + c]) continue;
    // snap to whole pixels so neighbouring modules don't leave hairline gaps
    const x0 = Math.round(x + (c + 4) * cell), y0 = Math.round(y + (r + 4) * cell);
    ctx.fillRect(x0, y0, Math.round(x + (c + 5) * cell) - x0, Math.round(y + (r + 5) * cell) - y0);
  }
}
