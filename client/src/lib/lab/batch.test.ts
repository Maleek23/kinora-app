/**
 * Copy/paste edits and batch looks: the look travels, the photo's own settings stay.
 *
 *   npm run test:client
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_PARAMS, LOOKS, type LabParams } from "./pipeline";
import { batchExportResult, batchManifest, batchPhotoFileName, editOnly, exportLookName, pastePatch, uniqueBatchFileName, withLook, type CopiedEdit } from "./batch";
import type { SavedLook } from "./gallery";

const photo = (p: Partial<LabParams>) => ({ ...DEFAULT_PARAMS, ...p }) as LabParams;

test("editOnly drops framing and the photo's own readings", () => {
  const e = editOnly(photo({ aspect: "4:5", cropZoom: 2, straighten: 3, flipH: true, sceneKelvin: 3200, stampDate: "2026-10-19", exposure: 0.5 }));
  for (const k of ["aspect", "cropZoom", "straighten", "flipH", "sceneKelvin", "stampDate"]) assert.equal((e as Record<string, unknown>)[k], undefined, k);
  assert.equal(e.exposure, 0.5);
});

test("pasting an edit replaces the grade but keeps the target's crop and white-balance reading", () => {
  const src: CopiedEdit = { params: editOnly(photo({ look: "film-500t", exposure: 0.4, grade: { fade: 0.2 } })), custom: null, from: "A", at: 0 };
  const target = photo({ look: "film-g200", contrast: 0.3, aspect: "1:1", straighten: -2, sceneKelvin: 5600 });
  const next = { ...target, ...pastePatch(target, src) };
  assert.equal(next.look, "film-500t"); assert.equal(next.exposure, 0.4); assert.deepEqual(next.grade, { fade: 0.2 });
  assert.equal(next.contrast, DEFAULT_PARAMS.contrast); // the target's own grade is replaced, not mixed
  assert.equal(next.aspect, "1:1"); assert.equal(next.straighten, -2); assert.equal(next.sceneKelvin, 5600);
});

test("a built-in look on many photos follows Develop's look rules and keeps each crop", () => {
  const id = LOOKS.find(l => l.id !== DEFAULT_PARAMS.look)!.id;
  const r = withLook({ params: photo({ aspect: "16:9", exposure: 0.2 }), custom: null }, { kind: "builtin", id });
  assert.equal(r.params.look, id); assert.equal(r.params.aspect, "16:9"); assert.equal(r.params.exposure, 0.2); assert.equal(r.custom, null);
});

test("a saved look brings its grade and LUT, never its own crop", () => {
  const look: SavedLook = { id: "x", name: "Mine", category: "Film", created: 0, params: photo({ look: "film-160s", saturation: -0.2, aspect: "2.39:1", straighten: 5 }), custom: { size: 2, data: new Float32Array(24), title: "t" } };
  const r = withLook({ params: photo({ aspect: "1:1" }), custom: null }, { kind: "saved", look });
  assert.equal(r.params.look, "film-160s"); assert.equal(r.params.saturation, -0.2);
  assert.equal(r.params.aspect, "1:1"); assert.equal(r.params.straighten, undefined);
  assert.equal(r.custom?.title, "t");
});

test("a batch output is named for the look it was graded with", () => {
  assert.equal(batchPhotoFileName("IMG_1234.jpg", "P-400 Portrait", "", "jpg"), "IMG_1234_P-400_Portrait_kinora.jpg");
  assert.equal(batchPhotoFileName("IMG 5.HEIC", "N-500T Night Cine", "_2048px", "jpg"), "IMG_5_N-500T_Night_Cine_kinora_2048px.jpg");
});

test("the export look name follows Develop: built-in name, else the custom LUT's title", () => {
  assert.equal(exportLookName(photo({ look: "film-p400" }), null), "P-400 Portrait");
  assert.equal(exportLookName(photo({ look: "custom" }), { size: 2, data: new Float32Array(24), title: "My Imported LUT" }), "My Imported LUT");
  assert.equal(exportLookName(photo({ look: "custom" }), null), "Custom");
});

test("a long look name is capped in the file name", () => {
  assert.equal(batchPhotoFileName("IMG_1.jpg", "x".repeat(80), "", "jpg"), `IMG_1_${"x".repeat(40)}_kinora.jpg`);
});

test("repeated names in one batch are deduped with _2, _3, …", () => {
  const used = new Set<string>();
  assert.equal(uniqueBatchFileName("IMG_1_K-1_kinora.jpg", used), "IMG_1_K-1_kinora.jpg");
  assert.equal(uniqueBatchFileName("IMG_1_K-1_kinora.jpg", used), "IMG_1_K-1_kinora_2.jpg");
  assert.equal(uniqueBatchFileName("IMG_1_K-1_kinora.jpg", used), "IMG_1_K-1_kinora_3.jpg");
  // a name that already ends in _2 gets its own suffix rather than colliding
  assert.equal(uniqueBatchFileName("IMG_1_K-1_kinora_2.jpg", used), "IMG_1_K-1_kinora_2_2.jpg");
});

test("the manifest is returned separately from the photos, and only for multi-photo batches", async () => {
  const photos = [new File(["a"], "IMG_1_K-1_kinora.jpg"), new File(["b"], "IMG_1_K-1_kinora_2.jpg")];
  const entries = [
    { file: "IMG_1_K-1_kinora.jpg", original: "IMG_1.jpg", look: "K-1", recipe: null },
    { file: "IMG_1_K-1_kinora_2.jpg", original: "IMG_1.jpg", look: "K-1", recipe: null },
  ];
  const r = batchExportResult(photos, [], entries, new Date("2026-12-16T12:00:00Z"));
  assert.equal(r.files.length, 2); // the manifest is not counted among the photos
  assert.ok(r.files.every(f => f.type !== "text/plain"));
  assert.equal(r.manifest?.name, "kinora_batch_manifest.txt");
  const text = await r.manifest!.text();
  assert.match(text, /IMG_1_K-1_kinora\.jpg — from IMG_1\.jpg — look: K-1/);
  assert.match(text, /IMG_1_K-1_kinora_2\.jpg — from IMG_1\.jpg — look: K-1/); // manifest lines use the deduped names

  const single = batchExportResult([photos[0]], [], [entries[0]], new Date("2026-12-16T12:00:00Z"));
  assert.equal(single.manifest, null);
  assert.equal(single.files.length, 1);
});

test("the batch manifest names each file's look and recipe, and omits a recipe it doesn't have", () => {
  const m = batchManifest([
    { file: "IMG_1234_P-400_Portrait_kinora.jpg", original: "IMG_1234.jpg", look: "P-400 Portrait", recipe: "KNR1-ABC" },
    { file: "IMG_5_My_Imported_LUT_kinora.jpg", original: "IMG 5.HEIC", look: "My Imported LUT", recipe: null },
  ], new Date("2026-12-16T12:00:00Z"));
  assert.match(m, /Kinora batch export — 2026-12-16/);
  assert.match(m, /IMG_1234_P-400_Portrait_kinora\.jpg — from IMG_1234\.jpg — look: P-400 Portrait — recipe: KNR1-ABC/);
  assert.match(m, /IMG_5_My_Imported_LUT_kinora\.jpg — from IMG 5\.HEIC — look: My Imported LUT\n/);
});
