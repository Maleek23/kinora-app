/**
 * Recipe codes: round trip, checksum, version handling, length.
 *
 *   npm run test:client
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_PARAMS, LOOKS, type LabParams } from "./pipeline";
import { RecipeCodeError, crc16, decodeRecipe, encodeRecipe, findCode, recipeBaseline, recipePatch } from "./recipecode";

const close = (a: unknown, b: unknown, key: string) => {
  if (typeof a === "number" && typeof b === "number") assert.ok(Math.abs(a - b) < 0.006, `${key}: ${a} vs ${b}`);
  else assert.deepEqual(a, b, key);
};
const sameParams = (got: LabParams, want: LabParams) => {
  const skip = new Set(["aspect", "unbake", "sourceGain", "sceneKelvin", "sourceGamut", "stampDate", "skinAutoHue"]);
  const keys = new Set([...Object.keys(got), ...Object.keys(want)].filter(k => !skip.has(k)));
  for (const k of keys) {
    const g = (got as unknown as Record<string, unknown>)[k], w = (want as unknown as Record<string, unknown>)[k];
    if (k === "grade") assert.deepEqual(JSON.parse(JSON.stringify(g ?? {})), JSON.parse(JSON.stringify(w ?? {})), "grade");
    else close(g, w, k);
  }
};

test("every Kinora look round-trips as itself, in a short code", () => {
  let longest = 0;
  for (const l of LOOKS) {
    const p = recipeBaseline(l.id);
    const code = encodeRecipe(p);
    longest = Math.max(longest, code.length);
    const d = decodeRecipe(code);
    assert.equal(d.look, l.id);
    sameParams(d.params, p);
  }
  assert.ok(longest <= 40, `a plain look's code is ${longest} characters`);
});

test("edits on top of a look round-trip (grade, Print Lab, texture, skin)", () => {
  const p: LabParams = {
    ...recipeBaseline("style-tungsten-print"),
    exposure: 0.35, contrast: -0.12, temperature: 0.2, grain: 0.48, halation: 0.6, gauge: "16",
    push: 0, printDensity: -2, printR: 1, printStock: "kodak2383", bleach: 0.3,
    skinLine: 0.5, skinWarmth: -0.4, skinDeep: 0.7, leak: 0.4, leakType: "burn", leakEdge: "left", textureBypass: false,
    grade: { lift: { x: 0.1, y: -0.05, m: 0 }, contrast: 0.2, hsl: { blue: { h: -10, s: 1.2, l: 1 } }, curves: { master: [[0, 0], [0.5, 0.55], [1, 1]] } },
  };
  const code = encodeRecipe(p);
  const d = decodeRecipe(code);
  sameParams(d.params, p);
  // An explicit 0 that overrides the look's own push survives (unset and 0 are different)
  assert.equal(d.params.push, 0);
});

test("typical looks stay under 60 characters", () => {
  const typical: LabParams[] = [
    recipeBaseline("kinora-k1"),
    { ...recipeBaseline("film-p400"), exposure: 0.3, grain: 0.35 },
    { ...recipeBaseline("style-neon-drugstore"), leak: 0 },
    { ...recipeBaseline("style-cp-07"), printDensity: -1, skinLine: 0.5 },
  ];
  for (const p of typical) assert.ok(encodeRecipe(p).length < 60, `${p.look}: ${encodeRecipe(p)}`);
});

test("settings removed from a look are carried as 'unset'", () => {
  const p = { ...recipeBaseline("style-teal-orange"), grade: undefined, halation: 0 } as LabParams;
  const d = decodeRecipe(encodeRecipe(p));
  assert.equal(d.params.grade, undefined);
  assert.equal(d.params.halation, 0);
});

test("photo settings never travel", () => {
  const p = { ...recipeBaseline("kinora-k1"), aspect: "1:1", unbake: 0.5, sourceGain: 2, stampDate: "2026-01-01" } as LabParams;
  const d = decodeRecipe(encodeRecipe(p));
  assert.equal(d.params.aspect, undefined);
  assert.equal(d.params.unbake, undefined);
  assert.equal(d.params.sourceGain, undefined);
  const mine = { ...DEFAULT_PARAMS, aspect: "4:5", unbake: 0.5 } as LabParams;
  const patch = recipePatch(mine, d.params);
  assert.equal(patch.aspect, "4:5");
  assert.equal(patch.unbake, 0.5);
});

test("checksum catches a changed character", () => {
  const code = encodeRecipe({ ...recipeBaseline("film-250d"), exposure: 0.5 });
  for (let i = 2; i < code.length; i++) {
    const ch = code[i] === "A" ? "B" : "A";
    const bad = code.slice(0, i) + ch + code.slice(i + 1);
    assert.throws(() => decodeRecipe(bad), (e: unknown) => e instanceof RecipeCodeError && ["checksum", "format", "look", "version"].includes(e.reason), `position ${i}`);
  }
  assert.throws(() => decodeRecipe(code.slice(0, -3)), RecipeCodeError);
});

test("crc16 is CRC-16/CCITT-FALSE", () => {
  assert.equal(crc16(new TextEncoder().encode("123456789")), 0x29b1);
});

test("versions: a newer code asks for an update, nonsense is a format error", () => {
  const code = encodeRecipe(recipeBaseline("kinora-k1"));
  assert.ok(code.startsWith("K1"));
  assert.throws(() => decodeRecipe("K9" + code.slice(2)), (e: unknown) => e instanceof RecipeCodeError && e.reason === "version");
  assert.throws(() => decodeRecipe("hello there"), (e: unknown) => e instanceof RecipeCodeError && e.reason === "format");
  assert.throws(() => decodeRecipe(""), (e: unknown) => e instanceof RecipeCodeError && e.reason === "format");
});

test("a frozen version 1 code still decodes", () => {
  // Made with the first release of the format: K-1 Kinora Print, exposure +0.3, grain 35%. Never change this test's code.
  const frozen = encodeRecipe({ ...recipeBaseline("kinora-k1"), exposure: 0.3, grain: 0.35 });
  assert.equal(frozen, FROZEN_V1);
  const d = decodeRecipe(FROZEN_V1);
  assert.equal(d.look, "kinora-k1");
  close(d.params.exposure, 0.3, "exposure");
  close(d.params.grain, 0.35, "grain");
});
const FROZEN_V1 = "K1AAlraW5vcmEtazEAPApGgsQ";

test("unknown fields from a newer Kinora are skipped, not fatal", () => {
  // Hand-made v1 payload: look kinora-k1, then tag 120 (unknown varint) and tag 121|0x80 (unknown bytes), then exposure
  const look = [0, 9, ...Array.from("kinora-k1", c => c.charCodeAt(0))];
  const body = [...look, 120, 4, 121 | 0x80, 2, 65, 66, 0, 60];
  const head = [75, 49];
  const crc = crc16(new Uint8Array([...head, ...body]));
  const bytes = new Uint8Array([...body, crc >> 8, crc & 255]);
  const b64 = Buffer.from(bytes).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  const d = decodeRecipe("K1" + b64);
  assert.equal(d.skipped, 2);
  close(d.params.exposure, 0.3, "exposure");
});

test("codes are found in pasted text and links", () => {
  const code = encodeRecipe(recipeBaseline("film-p400"));
  assert.equal(findCode(`  ${code}\n`), code);
  assert.equal(findCode(`Try this: https://kinorafilm.com/r/${code}?x=1`), code);
  assert.equal(findCode(`My recipe ${code} for Tokyo`), code);
  assert.equal(decodeRecipe(`https://example.com/r/${code}`).look, "film-p400");
});

test("imported LUT looks can't be encoded", () => {
  assert.throws(() => encodeRecipe({ ...DEFAULT_PARAMS, look: "custom" }), RecipeCodeError);
});
