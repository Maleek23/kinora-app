/**
 * The oversize warning: full-size PNG/TIFF renders run to tens of MB, so the
 * export screen warns before rendering and suggests JPEG.
 *
 *   npm run test:client
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_PHOTO_CHOICE, OVERSIZE_PHOTO_BYTES, estimateBytes, oversizeWarning, type PhotoChoice } from "./photoexport";

const choice = (p: Partial<PhotoChoice>): PhotoChoice => ({ ...DEFAULT_PHOTO_CHOICE, ...p });

test("the incident case warns: full-size 4050 × 5400 PNG", () => {
  // The reported export: PNG at 4050 × 5400 came out at 76.3 MB.
  const w = oversizeWarning(choice({ format: "png", depth: 16 }), 4050, 5400);
  assert.ok(w, "a warning is shown");
  assert.match(w!, /MB/);
  assert.match(w!, /JPEG/);
  assert.ok(estimateBytes(choice({ format: "png", depth: 16 }), 4050, 5400) > OVERSIZE_PHOTO_BYTES);
});

test("full-size TIFF warns too, deflated or not", () => {
  assert.ok(oversizeWarning(choice({ format: "tiff", depth: 16, tiffDeflate: false }), 4050, 5400));
  assert.ok(oversizeWarning(choice({ format: "tiff", depth: 8, tiffDeflate: true }), 4050, 5400));
});

test("JPEG at the same size never warns — it is the suggestion", () => {
  assert.equal(oversizeWarning(choice({ format: "jpeg" }), 4050, 5400), null);
});

test("ordinary sizes stay quiet", () => {
  assert.equal(oversizeWarning(choice({ format: "png", depth: 16 }), 1080, 1080), null);
  assert.equal(oversizeWarning(choice({ format: "png", depth: 8 }), 2048, 2048), null);
  assert.equal(oversizeWarning(choice({ format: "tiff", depth: 16 }), 2048, 1536), null);
});
