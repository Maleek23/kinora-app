import { test } from "node:test";
import assert from "node:assert/strict";
import { md5Hex, adobeBase85, rgbTableBytes, writeLightroomProfile, LR_PROFILE_SIZE } from "./lrprofile";
import { bakeLut, lookOnly, DEFAULT_PARAMS, LOOKS, type LabParams } from "./pipeline";

const enc = (s: string) => new TextEncoder().encode(s);

test("MD5 matches RFC 1321 test vectors (upper-case, as Adobe names tables)", () => {
  assert.equal(md5Hex(enc("")), "D41D8CD98F00B204E9800998ECF8427E");
  assert.equal(md5Hex(enc("abc")), "900150983CD24FB0D6963F7D28E17F72");
  assert.equal(md5Hex(enc("12345678901234567890123456789012345678901234567890123456789012345678901234567890")), "57EDF4A22BE3C955AC49DA2E2107B67A");
});

/**
 * Decoder ported from xmpconverter's decode() (MIT, Michele Renzullo), which
 * mirrors Adobe's DNG SDK: base-85 with Adobe's table, 4-byte length, zlib.
 */
const DECODE = [0xFF,0x44,0xFF,0x54,0x53,0x52,0xFF,0x49,0x4B,0x4C,0x46,0x41,0xFF,0x3F,0x3E,0x45,0x00,0x01,0x02,0x03,0x04,0x05,0x06,0x07,0x08,0x09,0x40,0xFF,0xFF,0x42,0xFF,0x47,0x51,0x24,0x25,0x26,0x27,0x28,0x29,0x2A,0x2B,0x2C,0x2D,0x2E,0x2F,0x30,0x31,0x32,0x33,0x34,0x35,0x36,0x37,0x38,0x39,0x3A,0x3B,0x3C,0x3D,0x4D,0xFF,0x4E,0x43,0xFF,0x48,0x0A,0x0B,0x0C,0x0D,0x0E,0x0F,0x10,0x11,0x12,0x13,0x14,0x15,0x16,0x17,0x18,0x19,0x1A,0x1B,0x1C,0x1D,0x1E,0x1F,0x20,0x21,0x22,0x23,0x4F,0x4A,0x50,0xFF,0xFF];
function refBase85Decode(s: string): Uint8Array {
  const out: number[] = []; let phase = 0, value = 0;
  for (const ch of s) {
    const e = ch.charCodeAt(0); if (e < 32 || e > 127) continue;
    const d = DECODE[e - 32]; if (d > 85) continue;
    phase++;
    value = phase === 1 ? d : value + d * 85 ** (phase - 1);
    if (phase === 5) { const w = value >>> 0; out.push(w & 255, (w >>> 8) & 255, (w >>> 16) & 255, (w >>> 24) & 255); phase = 0; }
  }
  const w = value >>> 0;
  if (phase >= 2) out.push(w & 255); if (phase >= 3) out.push((w >>> 8) & 255); if (phase >= 4) out.push((w >>> 16) & 255);
  return new Uint8Array(out);
}
async function refDecode(xmp: string) {
  const name = /crs:RGBTable="([0-9A-F]{32})"/.exec(xmp)![1];
  const body = new RegExp(`crs:Table_${name}="([^"]+)"`).exec(xmp)![1];
  const raw = refBase85Decode(body);
  const size = new DataView(raw.buffer).getUint32(0, true);
  const inflated = new Uint8Array(await new Response(new Blob([raw.slice(4)]).stream().pipeThrough(new DecompressionStream("deflate"))).arrayBuffer());
  assert.equal(inflated.length, size);
  const v = new DataView(inflated.buffer), n = inflated[12];
  const nop = Array.from({ length: n }, (_, i) => Math.floor((i * 0xffff + (n >> 1)) / (n - 1)));
  const cube: number[] = [];
  for (let rI = 0; rI < n; rI++) for (let gI = 0; gI < n; gI++) for (let bI = 0; bI < n; bI++) {
    const idx = (8 + (rI + gI * n + bI * n * n) * 3) * 2;
    cube.push(((v.getUint16(idx, true) + nop[bI]) & 0xffff) / 65535, ((v.getUint16(idx + 2, true) + nop[gI]) & 0xffff) / 65535, ((v.getUint16(idx + 4, true) + nop[rI]) & 0xffff) / 65535);
  }
  return { name, n, cube, fingerprint: md5Hex(inflated), header: [0, 1, 2, 3].map(i => v.getUint32(i * 4, true)), footer: [v.getUint32(16 + n ** 3 * 6, true), v.getUint32(20 + n ** 3 * 6, true), v.getUint32(24 + n ** 3 * 6, true), v.getFloat64(28 + n ** 3 * 6, true), v.getFloat64(36 + n ** 3 * 6, true)] };
}

test("a Kinora look round-trips through the reference decoder within 16-bit precision", async () => {
  const look = LOOKS.find(l => l.id !== "custom" && l.id !== "none")!;
  const lut = bakeLut(lookOnly({ ...DEFAULT_PARAMS, look: look.id } as LabParams), null, LR_PROFILE_SIZE);
  const xmp = await writeLightroomProfile(lut, LR_PROFILE_SIZE, `${look.name} look`);
  const d = await refDecode(xmp);
  assert.equal(d.n, 32);
  assert.deepEqual(d.header, [1, 1, 3, 32]);
  assert.deepEqual(d.footer, [0, 1, 0, 0, 2]); // sRGB primaries + curve, clip, amount 0-200%
  assert.equal(d.fingerprint, d.name, "the table's name is the MD5 of its bytes");
  assert.equal(d.cube.length, lut.length);
  let max = 0;
  for (let i = 0; i < lut.length; i++) max = Math.max(max, Math.abs(d.cube[i] - Math.min(1, Math.max(0, lut[i]))));
  assert.ok(max < 1 / 65535 + 1e-9, `max error ${max}`);
  assert.match(xmp, /crs:PresetType="Look"/);
  assert.match(xmp, new RegExp(`<rdf:li xml:lang="x-default">${look.name} look</rdf:li>`));
});

test("the identity LUT stores all zeros (the DNG no-op table)", () => {
  const n = 4, id = new Float32Array(n ** 3 * 3); let i = 0;
  for (let b = 0; b < n; b++) for (let g = 0; g < n; g++) for (let r = 0; r < n; r++) { id[i++] = r / (n - 1); id[i++] = g / (n - 1); id[i++] = b / (n - 1); }
  const t = rgbTableBytes(id, n);
  assert.ok(t.slice(16, 16 + n ** 3 * 6).every(x => x === 0));
});

test("base-85 tail: k leftover bytes take k + 1 digits", () => {
  assert.equal(adobeBase85(new Uint8Array([0, 0, 0, 0])).length, 5);
  assert.equal(adobeBase85(new Uint8Array([1, 2, 3, 4, 5])).length, 7);
  assert.deepEqual(Array.from(refBase85Decode(adobeBase85(new Uint8Array([9, 200, 7, 255, 1, 2])))), [9, 200, 7, 255, 1, 2]);
});
