/**
 * Finished-photo delivery outcomes: a dismissed share sheet is a cancel, not
 * a download; "Saved" is claimed only for a verified save.
 *
 *   npm run test:client
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { createPhotoExportSession, deliverFile, deliveryReadyText, deliveryStatusText, deliveryVerified, isAbortError, isPreparedDelivery, prepareDelivery, type DeliverDeps } from "./deliver";

const abortError = () => { const e = new Error("cancelled"); e.name = "AbortError"; return e; };

/** Deps with call counters; override one leg at a time. */
function deps(over: Partial<DeliverDeps> = {}) {
  const calls = { share: 0, fallback: 0 };
  const d: DeliverDeps = {
    canShare: () => true,
    share: async () => { calls.share++; },
    fallback: async () => { calls.fallback++; return "downloaded"; },
    ...over,
  };
  return { d, calls };
}

test("isAbortError recognises share-sheet dismissal only", () => {
  assert.equal(isAbortError(abortError()), true);
  assert.equal(isAbortError(new DOMException("x", "AbortError")), true);
  assert.equal(isAbortError(new Error("nope")), false);
  assert.equal(isAbortError(null), false);
  assert.equal(isAbortError("AbortError"), false);
});

test("dismissing the share sheet is cancelled — and no download follows", async () => {
  let shares = 0, fallbacks = 0;
  const outcome = await deliverFile({
    canShare: () => true,
    share: async () => { shares++; throw abortError(); },
    fallback: async () => { fallbacks++; return "downloaded"; },
  });
  assert.equal(outcome, "cancelled");
  assert.equal(shares, 1);
  assert.equal(fallbacks, 0, "a cancel must never fall back to a download");
});

test("a completed share is shared, with no fallback", async () => {
  const { d, calls } = deps();
  assert.equal(await deliverFile(d), "shared");
  assert.equal(calls.share, 1);
  assert.equal(calls.fallback, 0);
});

test("a real share failure falls back to a download", async () => {
  const { d, calls } = deps({ share: async () => { throw new Error("share rejected"); } });
  assert.equal(await deliverFile(d), "downloaded");
  assert.equal(calls.fallback, 1);
});

test("no file sharing: the fallback decides — bridge means native-saved", async () => {
  const bridge = deps({ canShare: () => false, fallback: async () => "native-saved" as const });
  assert.equal(await deliverFile(bridge.d), "native-saved");
  assert.equal(bridge.calls.share, 0);
  const plain = deps({ canShare: () => false });
  assert.equal(await deliverFile(plain.d), "downloaded");
});

test("a failing fallback propagates (the caller's error state is the failed ending)", async () => {
  const { d } = deps({ canShare: () => false, fallback: async () => { throw new Error("Photos unavailable"); } });
  await assert.rejects(() => deliverFile(d), /Photos unavailable/);
});

test("only native-saved and shared may claim a verified save", () => {
  assert.equal(deliveryVerified("native-saved"), true);
  assert.equal(deliveryVerified("shared"), true);
  assert.equal(deliveryVerified("downloaded"), false);
  assert.equal(deliveryVerified("cancelled"), false);
  assert.equal(deliveryVerified("failed"), false);
});

test("the status verb matches what actually happened", () => {
  const stats = "4050 × 5400 · 76.3 MB";
  assert.equal(deliveryStatusText("native-saved", stats), "Saved: 4050 × 5400 · 76.3 MB");
  const shared = deliveryStatusText("shared", stats);
  assert.equal(shared, "4050 × 5400 · 76.3 MB · Shared");
  assert.ok(!shared.startsWith("Saved"), "a share is not a claimed save");
  assert.equal(deliveryStatusText("downloaded", stats, { ios: true }), "4050 × 5400 · 76.3 MB · Downloaded to Files › Downloads");
  assert.equal(deliveryStatusText("downloaded", stats), "4050 × 5400 · 76.3 MB · Downloaded");
  assert.equal(deliveryStatusText("downloaded", stats, { ios: false }), "4050 × 5400 · 76.3 MB · Downloaded");
  const cancelled = deliveryStatusText("cancelled", stats);
  assert.equal(cancelled, "Not saved — export cancelled.");
  assert.ok(!cancelled.includes("Saved:"), "a cancel never reads as a save");
});

/* Two-step delivery: the render is held, the Save / Share tap delivers. */

const STATS = "4050 × 5400 · 76.3 MB";

test("preparing a delivery attempts nothing — no share, no download", () => {
  const { d, calls } = deps();
  const p = prepareDelivery(d, STATS);
  assert.equal(p.kind, "prepared");
  assert.equal(p.stats, STATS);
  assert.equal(calls.share, 0, "the render step must not share: iOS activation is already spent");
  assert.equal(calls.fallback, 0, "the render step must not download either");
  assert.ok(isPreparedDelivery(p));
  assert.ok(!isPreparedDelivery({ outcome: "shared", stats: STATS }));
  assert.ok(!isPreparedDelivery(null));
});

test("session: a render lands in ready, and the Save / Share tap shares it", async () => {
  const { d, calls } = deps();
  const s = createPhotoExportSession();
  assert.equal(s.state, "empty");
  s.attach(prepareDelivery(d, STATS));
  assert.equal(s.state, "ready");
  assert.equal(calls.share, 0, "still nothing delivered before the tap");
  const done = await s.deliver();
  assert.equal(done.outcome, "shared");
  assert.equal(done.stats, STATS);
  assert.equal(calls.share, 1);
  assert.equal(calls.fallback, 0);
  assert.equal(s.state, "done");
  assert.equal(s.prepared, null, "a delivered render is released");
  assert.equal(s.last?.outcome, "shared");
});

test("session: a cancelled share returns to ready with the file retained — and a retry shares", async () => {
  let attempts = 0;
  const { d, calls } = deps({
    share: async () => { attempts++; if (attempts === 1) throw abortError(); },
  });
  const s = createPhotoExportSession();
  s.attach(prepareDelivery(d, STATS));
  const first = await s.deliver();
  assert.equal(first.outcome, "cancelled");
  assert.equal(s.state, "ready", "a cancel must not strand the rendered file");
  assert.ok(s.prepared, "the render is still held after a cancel");
  assert.equal(calls.fallback, 0, "a cancel never falls back to a download");
  const second = await s.deliver();
  assert.equal(second.outcome, "shared");
  assert.equal(attempts, 2, "the retry calls share again on the same render");
  assert.equal(s.state, "done");
});

test("session: the download fallback is the outcome, labelled for Files on iOS", async () => {
  const { d, calls } = deps({ canShare: () => false });
  const s = createPhotoExportSession();
  s.attach(prepareDelivery(d, STATS));
  const done = await s.deliver();
  assert.equal(done.outcome, "downloaded");
  assert.equal(calls.fallback, 1);
  assert.equal(s.state, "done");
  assert.equal(
    deliveryStatusText(done.outcome, done.stats, { ios: true }),
    "4050 × 5400 · 76.3 MB · Downloaded to Files › Downloads",
  );
});

test("session: a hard delivery failure returns to ready and propagates", async () => {
  const { d } = deps({ canShare: () => false, fallback: async () => { throw new Error("Photos unavailable"); } });
  const s = createPhotoExportSession();
  s.attach(prepareDelivery(d, STATS));
  await assert.rejects(() => s.deliver(), /Photos unavailable/);
  assert.equal(s.state, "ready", "the render survives a failed delivery attempt");
  assert.ok(s.prepared);
});

test("session: clear drops the held render; delivering with none held is an error", async () => {
  const { d } = deps();
  const s = createPhotoExportSession();
  await assert.rejects(() => s.deliver(), /No rendered photo/);
  s.attach(prepareDelivery(d, STATS));
  s.clear();
  assert.equal(s.state, "empty");
  assert.equal(s.prepared, null);
  await assert.rejects(() => s.deliver(), /No rendered photo/);
});

test("the ready line states the render and claims no save", () => {
  const ready = deliveryReadyText(STATS);
  assert.equal(ready, "Ready: 4050 × 5400 · 76.3 MB — not saved yet.");
  assert.ok(!ready.includes("Saved:"), "ready is not a save");
});
