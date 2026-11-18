/**
 * Lightroom / Camera Raw profile (.xmp) with the look's exact 3D LUT inside.
 *
 * Lightroom can't open .cube files, but it loads "enhanced profiles": an XMP
 * whose crs:RGBTable names a LUT stored in the same file. The table layout
 * follows Adobe's DNG SDK (dng_rgb_table), as re-implemented in the MIT
 * licensed xmpconverter by Michele Renzullo:
 *
 *   uint32 1, 1, 3, N                 table kind (RGB), version, dimensions, divisions
 *   N³ × 3 × uint16 (little-endian)   red slowest, blue fastest; each value is
 *                                     round(v × 65535) minus the identity value
 *                                     for that grid index, wrapping as uint16
 *   uint32 primaries, gamma, gamut    0 = sRGB, 1 = sRGB curve, 0 = clip
 *   float64 min, max amount           0.0 and 2.0 (the Amount slider runs 0-200)
 *
 * The block is fingerprinted with MD5 (upper-case hex: the table's name),
 * prefixed with its length, zlib-compressed and written in Adobe's base-85.
 * Camera Raw takes at most 32 points, so profiles are baked at 32.
 */

export const LR_PROFILE_SIZE = 32;
const B85 = "0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ.-:+=^!/*?`'|()[]{}@%$#";

/** The binary table, from an RGB float LUT in .cube order (red fastest). */
export function rgbTableBytes(lut: Float32Array, n: number): Uint8Array {
  const bytes = new Uint8Array(16 + n * n * n * 6 + 28);
  const v = new DataView(bytes.buffer);
  [1, 1, 3, n].forEach((x, i) => v.setUint32(i * 4, x, true));
  const nop = Array.from({ length: n }, (_, i) => Math.floor((i * 0xffff + (n >> 1)) / (n - 1)));
  const q = (x: number) => Math.round(Math.min(1, Math.max(0, x)) * 65535);
  for (let b = 0, j = 0; b < n; b++) for (let g = 0; g < n; g++) for (let r = 0; r < n; r++, j += 3) {
    const at = 16 + (r * n * n + g * n + b) * 6;
    v.setUint16(at, (q(lut[j]) - nop[r]) & 0xffff, true);
    v.setUint16(at + 2, (q(lut[j + 1]) - nop[g]) & 0xffff, true);
    v.setUint16(at + 4, (q(lut[j + 2]) - nop[b]) & 0xffff, true);
  }
  const f = 16 + n * n * n * 6;
  v.setUint32(f, 0, true); v.setUint32(f + 4, 1, true); v.setUint32(f + 8, 0, true);
  v.setFloat64(f + 12, 0, true); v.setFloat64(f + 20, 2, true);
  return bytes;
}

/** Adobe's base-85: little-endian 32-bit words, least significant digit first; a tail of k bytes takes k + 1 digits. */
export function adobeBase85(data: Uint8Array): string {
  const padded = new Uint8Array(Math.ceil(data.length / 4) * 4); padded.set(data);
  const v = new DataView(padded.buffer);
  let out = "", left = data.length;
  for (let i = 0; left > 0; i += 4) {
    let x = v.getUint32(i, true);
    for (let j = 0; j < 5; j++, x = Math.floor(x / 85)) {
      out += B85[x % 85];
      if (j > 0 && --left === 0) break;
    }
  }
  return out;
}

async function zlib(data: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([data]).stream().pipeThrough(new CompressionStream("deflate"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** MD5 as upper-case hex (RFC 1321). Only used for the table's name, not for security. */
export function md5Hex(msg: Uint8Array): string {
  const K = Array.from({ length: 64 }, (_, i) => Math.floor(Math.abs(Math.sin(i + 1)) * 2 ** 32) >>> 0);
  const S = [7, 12, 17, 22, 5, 9, 14, 20, 4, 11, 16, 23, 6, 10, 15, 21];
  const len = msg.length, total = (((len + 8) >> 6) + 1) * 64;
  const buf = new Uint8Array(total); buf.set(msg); buf[len] = 0x80;
  const dv = new DataView(buf.buffer);
  dv.setUint32(total - 8, (len * 8) >>> 0, true); dv.setUint32(total - 4, Math.floor(len / 0x20000000), true);
  let a0 = 0x67452301, b0 = 0xefcdab89, c0 = 0x98badcfe, d0 = 0x10325476;
  for (let o = 0; o < total; o += 64) {
    let a = a0, b = b0, c = c0, d = d0;
    for (let i = 0; i < 64; i++) {
      let f: number, g: number;
      if (i < 16) { f = (b & c) | (~b & d); g = i; }
      else if (i < 32) { f = (d & b) | (~d & c); g = (5 * i + 1) % 16; }
      else if (i < 48) { f = b ^ c ^ d; g = (3 * i + 5) % 16; }
      else { f = c ^ (b | ~d); g = (7 * i) % 16; }
      const t = d; d = c; c = b;
      const x = (a + f + K[i] + dv.getUint32(o + g * 4, true)) >>> 0, s = S[(i >> 4) * 4 + (i % 4)];
      b = (b + ((x << s) | (x >>> (32 - s)))) >>> 0; a = t;
    }
    a0 = (a0 + a) >>> 0; b0 = (b0 + b) >>> 0; c0 = (c0 + c) >>> 0; d0 = (d0 + d) >>> 0;
  }
  return [a0, b0, c0, d0].map(w => [0, 8, 16, 24].map(sh => ((w >>> sh) & 0xff).toString(16).padStart(2, "0")).join("")).join("").toUpperCase();
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/**
 * The .xmp text. `lut` must be LR_PROFILE_SIZE points, .cube order, sRGB in and out.
 * `group` is the folder the profile shows under in Lightroom's profile browser.
 */
export async function writeLightroomProfile(lut: Float32Array, n: number, name: string, group = "Kinora"): Promise<string> {
  if (n > 32) throw new Error("Lightroom profiles hold at most 32-point LUTs.");
  const table = rgbTableBytes(lut, n);
  const fp = md5Hex(table);
  const z = await zlib(table);
  const packed = new Uint8Array(4 + z.length);
  new DataView(packed.buffer).setUint32(0, table.length, true); packed.set(z, 4);
  const uuid = md5Hex(new TextEncoder().encode(`${fp}:${name}`));
  return `<x:xmpmeta xmlns:x="adobe:ns:meta/" x:xmptk="Adobe XMP Core 7.0-c000 1.000000, 0000/00/00-00:00:00        ">
 <rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">
  <rdf:Description rdf:about=""
    xmlns:crs="http://ns.adobe.com/camera-raw-settings/1.0/"
   crs:PresetType="Look"
   crs:Cluster=""
   crs:UUID="${uuid}"
   crs:SupportsAmount="True"
   crs:SupportsColor="True"
   crs:SupportsMonochrome="True"
   crs:SupportsHighDynamicRange="True"
   crs:SupportsNormalDynamicRange="True"
   crs:SupportsSceneReferred="True"
   crs:SupportsOutputReferred="True"
   crs:RequiresRGBTables="False"
   crs:CameraModelRestriction=""
   crs:Copyright="Made in Kinora"
   crs:ContactInfo=""
   crs:Version="14.3"
   crs:ProcessVersion="11.0"
   crs:ConvertToGrayscale="False"
   crs:RGBTable="${fp}"
   crs:Table_${fp}="${adobeBase85(packed)}"
   crs:HasSettings="True">
   <crs:Name>
    <rdf:Alt>
     <rdf:li xml:lang="x-default">${esc(name)}</rdf:li>
    </rdf:Alt>
   </crs:Name>
   <crs:ShortName>
    <rdf:Alt>
     <rdf:li xml:lang="x-default"/>
    </rdf:Alt>
   </crs:ShortName>
   <crs:SortName>
    <rdf:Alt>
     <rdf:li xml:lang="x-default"/>
    </rdf:Alt>
   </crs:SortName>
   <crs:Group>
    <rdf:Alt>
     <rdf:li xml:lang="x-default">${esc(group)}</rdf:li>
    </rdf:Alt>
   </crs:Group>
   <crs:Description>
    <rdf:Alt>
     <rdf:li xml:lang="x-default"/>
    </rdf:Alt>
   </crs:Description>
  </rdf:Description>
 </rdf:RDF>
</x:xmpmeta>
`;
}
