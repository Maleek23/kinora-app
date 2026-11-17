/**
 * Pay at export: everything in the editor is free; plans gate only the files.
 *
 *   npm run test:server
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { TIER_CONFIG, batchGate, lutGate, photoGate, videoGate } from "../../shared/tiers";

test("every plan can use every look in the editor", () => {
  for (const t of ["free", "plus", "pro"] as const) assert.equal(TIER_CONFIG[t].lookLibrary, "full", t);
});

test("free photos export up to 2K; full size asks for Plus and offers 2K free", () => {
  assert.equal(photoGate("free", { longEdge: 2048 }), null);
  const g = photoGate("free", { longEdge: 4032 });
  assert.equal(g?.need, "plus"); assert.ok(g?.free?.includes("2048"));
  assert.equal(photoGate("free", { longEdge: 1800, deep: true })?.need, "plus");
  assert.equal(photoGate("plus", { longEdge: 8000, deep: true }), null);
  assert.equal(photoGate(undefined, { longEdge: 9000 })?.need, "plus"); // signed out = free
});

test("free LUTs: 3 a month at 17/33 .cube; .3dl is Plus; 65 and log are Pro", () => {
  assert.equal(lutGate("free", { grid: 33, format: "cube", used: 2 }), null);
  assert.equal(lutGate("free", { grid: 33, format: "cube", used: 3 })?.need, "plus");
  assert.equal(lutGate("free", { grid: 17, format: "3dl", used: 0 })?.need, "plus");
  assert.equal(lutGate("free", { grid: 65, format: "cube", used: 0 })?.need, "pro");
  assert.equal(lutGate("plus", { grid: 65, format: "cube", used: 99 })?.need, "pro");
  assert.equal(lutGate("plus", { grid: 33, format: "cube", log: true, used: 0 })?.need, "pro");
  assert.equal(lutGate("plus", { grid: 33, format: "cube", used: 99 }), null); // unlimited
  assert.equal(lutGate("pro", { grid: 65, format: "cube", log: true, used: 0 }), null);
});

test("video: free 15 s at 1080p; Plus 3 min in 4K; Pro unlimited", () => {
  assert.equal(videoGate("free", { seconds: 14, longEdge: 1920 }), null);
  assert.equal(videoGate("free", { seconds: 30, longEdge: 1920 })?.need, "plus");
  assert.equal(videoGate("free", { seconds: 600, longEdge: 1920 })?.need, "pro");
  const k4 = videoGate("free", { seconds: 10, longEdge: 3840 });
  assert.equal(k4?.need, "plus"); assert.ok(k4?.free);
  assert.equal(videoGate("plus", { seconds: 170, longEdge: 3840 }), null);
  assert.equal(videoGate("plus", { seconds: 300, longEdge: 1920 })?.need, "pro");
  assert.equal(videoGate("pro", { seconds: 3600, longEdge: 3840 }), null);
});

test("batch export is Pro", () => {
  assert.equal(batchGate("free")?.need, "pro");
  assert.equal(batchGate("plus")?.need, "pro");
  assert.equal(batchGate("pro"), null);
});

test("prices are unchanged", () => {
  assert.equal(TIER_CONFIG.plus.priceMonthly, 4.99); assert.equal(TIER_CONFIG.plus.priceYearly, 39.99);
  assert.equal(TIER_CONFIG.pro.priceMonthly, 9.99); assert.equal(TIER_CONFIG.pro.priceYearly, 79.99);
});
