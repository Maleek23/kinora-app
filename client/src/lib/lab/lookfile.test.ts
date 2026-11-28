/**
 * .kinora look files: round trip, forward compatibility, and the promise that
 * per-photo settings never travel with a look.
 *
 *   npm run test:client
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_PARAMS, PHOTO_KEYS, lookOnly, type CustomLut, type LabParams } from "./pipeline";
import { KINORA_FORMAT, KINORA_VERSION, readKinora, writeKinora } from "./lookfile";
import { kinoraFileSchema } from "@shared/kinora";

const custom = (): CustomLut => ({
  size: 2,
  title: "Test LUT",
  data: new Float32Array(2 ** 3 * 3).map((_, i) => (i % 5) / 4),
});

const photoParams = (): LabParams => ({
  ...DEFAULT_PARAMS,
  look: "kinora-k1",
  exposure: 0.35,
  grain: 0.4,
  grade: { contrast: 0.2, lift: { x: 0.1, y: -0.05, m: 0 } },
  aspect: "4:5",
  cropZoom: 2,
  cropX: 0.2,
  cropY: -0.1,
  cropTurn: true,
  straighten: 3,
  flipH: true,
  flipV: false,
  unbake: 0.5,
  sourceGain: 2,
  sceneKelvin: 5000,
  sourceGamut: "p3",
  stampDate: "2026-01-01",
  skinAutoHue: 12,
});

test("a look round-trips, and per-photo settings never travel", () => {
  const params = photoParams();
  const created = 1_700_000_000_000;
  const text = writeKinora({ name: "Test look", params, custom: custom(), category: "Test", origin: "develop", created });
  const file = JSON.parse(text);

  assert.equal(file.format, KINORA_FORMAT);
  assert.equal(file.version, KINORA_VERSION);
  assert.equal(file.created, new Date(created).toISOString());
  for (const k of PHOTO_KEYS) assert.equal(file.settings[k], undefined, `${k} must not be written`);

  const { look, warnings } = readKinora(text);
  assert.deepEqual(warnings, []);
  assert.equal(look.name, "Test look");
  assert.equal(look.category, "Test");
  assert.equal(look.created, created);
  assert.equal(look.version, KINORA_VERSION);
  assert.equal(look.params.look, "kinora-k1");
  assert.equal(look.params.exposure, 0.35);
  assert.equal(look.params.grain, 0.4);
  assert.equal(look.params.grade?.contrast, 0.2);
  // The photo's own readings fall back to the reader's defaults, not the file's.
  assert.equal(look.params.unbake, DEFAULT_PARAMS.unbake);
  assert.equal((look.params as unknown as Record<string, unknown>).cropZoom, undefined);
  assert.equal(look.custom?.size, 2);
  assert.equal(look.custom?.title, "Test LUT");
  assert.deepEqual(Array.from(look.custom!.data), Array.from(custom().data));
});

test("the writer's output validates against the shared schema", () => {
  const text = writeKinora({ name: "Schema look", params: photoParams(), custom: custom() });
  const parsed = kinoraFileSchema.safeParse(JSON.parse(text));
  assert.equal(parsed.success, true);
});

test("an unknown setting is reported and left out", () => {
  const text = writeKinora({ name: "Unknown", params: { ...DEFAULT_PARAMS } });
  const file = JSON.parse(text);
  file.settings.mystery = 1;
  const { look, warnings } = readKinora(JSON.stringify(file));
  assert.ok(warnings.some(w => w.includes("mystery")));
  assert.equal((look.params as unknown as Record<string, unknown>).mystery, undefined);
});

test("a newer file is refused with a useful message", () => {
  const text = writeKinora({ name: "Newer", params: { ...DEFAULT_PARAMS } });
  const file = JSON.parse(text);
  file.version = KINORA_VERSION + 1;
  assert.throws(() => readKinora(JSON.stringify(file)), /newer Kinora/);
});

test("a damaged custom LUT is left out, not guessed", () => {
  const text = writeKinora({ name: "Damaged", params: { ...DEFAULT_PARAMS, look: "custom" }, custom: custom() });
  const file = JSON.parse(text);
  file.custom.data = "AAAA"; // not size³ × 3 floats
  const { look, warnings } = readKinora(JSON.stringify(file));
  assert.equal(look.custom, null);
  assert.equal(look.params.look, DEFAULT_PARAMS.look);
  assert.ok(warnings.some(w => w.includes("damaged")));
});

test("lookOnly strips every per-photo key", () => {
  const out = lookOnly(photoParams()) as unknown as Record<string, unknown>;
  for (const k of PHOTO_KEYS) assert.equal(out[k], undefined, `${k} must be stripped`);
  assert.equal(out.exposure, 0.35);
  assert.equal(out.grain, 0.4);
});
