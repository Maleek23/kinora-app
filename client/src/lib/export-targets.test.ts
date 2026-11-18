/**
 * Develop › Export: each target on the knob maps to a real engine export,
 * every log input it names exists, and 65-point grids are Pro.
 *
 *   npm run test:client
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { TARGETS, jobFor, lutBytes } from "../pages/lab/develop/exportTargets";
import { LOG_SPACES } from "./lab/logspaces";
import { canUseGridSize } from "../../../shared/tiers";

test("the knob has the seven targets, in order", () => {
  assert.deepEqual(TARGETS.map((t) => t.name), ["CapCut", "Resolve", "Apple Log", "DJI D-Log M", "S-Log3", "DWG", "Lightroom", "Photo"]);
});

test("normal-video targets write a plain LUT; .3dl is always 17-point", () => {
  assert.deepEqual(jobFor("capcut", "normal", 33, "cube", "slog3"), { kind: "lut", size: 33, format: "cube" });
  assert.deepEqual(jobFor("capcut", "normal", 65, "3dl", "slog3"), { kind: "lut", size: 17, format: "3dl" });
  assert.deepEqual(jobFor("resolve", "normal", 17, "cube", "slog3"), { kind: "lut", size: 17, format: "cube" });
});

test("log targets bake from the right camera log, in the right project", () => {
  assert.deepEqual(jobFor("resolve", "log", 33, "cube", "bmd-film-gen5"), { kind: "log", spaceId: "bmd-film-gen5", size: 33, project: "yrgb" });
  assert.deepEqual(jobFor("applelog", "log", 65, "cube", "x"), { kind: "log", spaceId: "applelog", size: 65, project: "yrgb" });
  assert.deepEqual(jobFor("dlogm", "log", 33, "cube", "x"), { kind: "log", spaceId: "rec709-camera", size: 33, project: "yrgb" });
  assert.deepEqual(jobFor("slog3", "log", 33, "cube", "x"), { kind: "log", spaceId: "slog3", size: 33, project: "yrgb" });
  assert.deepEqual(jobFor("dwg", "log", 33, "cube", "x"), { kind: "log", spaceId: "davinci-intermediate", size: 33, project: "managed" });
  assert.deepEqual(jobFor("photo", "normal", 33, "cube", "x"), { kind: "finished" });
  assert.deepEqual(jobFor("lightroom", "normal", 65, "cube", "x"), { kind: "lut", size: 32, format: "xmp" });
  for (const t of TARGETS) {
    const j = jobFor(t.id, "log", 33, "cube", "slog3");
    if (j.kind === "log") assert.ok(LOG_SPACES.some((s) => s.id === j.spaceId), `${t.id}: ${j.spaceId}`);
  }
});

test("the LCD's size estimate is in the right range", () => {
  assert.equal(Math.round(lutBytes(33, "cube") / 1000), 971);
  assert.ok(lutBytes(65, "cube") > 7e6);
  assert.ok(lutBytes(17, "3dl") < 1e5);
});

test("65-point grids are Pro", () => {
  assert.equal(canUseGridSize("free", 65), false);
  assert.equal(canUseGridSize("plus", 65), false);
  assert.equal(canUseGridSize("pro", 65), true);
  assert.equal(canUseGridSize("free", 33), true);
});
