/**
 * Check LUT grade: banding can never read "Excellent".
 *
 *   npm run test:client
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { scoreLut } from "./lutscore";

const clean = { hasInvalidPoints: false, outOfRangeCount: 0, bandingDetected: false };

test("a clean LUT is Excellent", () => {
  assert.deepEqual(scoreLut(clean), { score: 100, label: "Excellent", variant: "default" });
});

test("banding alone caps the grade at Good", () => {
  const r = scoreLut({ ...clean, bandingDetected: true });
  assert.notEqual(r.label, "Excellent");
  assert.equal(r.label, "Good");
  assert.ok(r.score <= 79);
});

test("banding plus invalid points is an issue", () => {
  assert.equal(scoreLut({ ...clean, bandingDetected: true, hasInvalidPoints: true }).label, "Issues Detected");
});

test("out-of-range points lower the score, never below zero", () => {
  assert.equal(scoreLut({ ...clean, outOfRangeCount: 100 }).score, 90);
  assert.ok(scoreLut({ hasInvalidPoints: true, bandingDetected: true, outOfRangeCount: 10_000 }).score >= 0);
});
