import { test } from "node:test";
import assert from "node:assert/strict";
import { connectionLost, sharedDb } from "./idb";

type Req = { result?: unknown; error?: unknown; onsuccess?: () => void; onerror?: () => void; onupgradeneeded?: () => void };
const fake = (answer: (r: Req, n: number) => void) => {
  let n = 0;
  (globalThis as unknown as { indexedDB: unknown }).indexedDB = { open: () => { const r: Req = {}; const k = ++n; setTimeout(() => answer(r, k), 1); return r; } };
  return () => n;
};
const opens = (r: Req, n: number) => { r.result = { n, close() {} }; r.onsuccess?.(); };

test("reads share one connection", async () => {
  const count = fake(opens);
  const db = sharedDb("t", 1, () => {});
  await Promise.all([1, 2, 3].map(() => db.use(async d => d)));
  await db.use(async d => d);
  assert.equal(count(), 1);
});

test("a connection iOS dropped is opened again and the read retried", async () => {
  const count = fake(opens);
  const db = sharedDb("t", 1, () => {});
  let calls = 0;
  const got = await db.use(async d => {
    if (++calls === 1) throw Object.assign(new Error("Connection to Indexed Database server lost. Refresh the page to try again"), { name: "UnknownError" });
    return (d as unknown as { n: number }).n;
  });
  assert.equal(got, 2); assert.equal(count(), 2);
});

test("an ordinary error is passed on, not retried", async () => {
  const count = fake(opens);
  const db = sharedDb("t", 1, () => {});
  await assert.rejects(db.use(async () => { throw Object.assign(new Error("full"), { name: "QuotaExceededError" }); }), /full/);
  assert.equal(count(), 1);
  assert.equal(connectionLost({ name: "QuotaExceededError", message: "full" }), false);
});

test("storage that never answers gives up with a message, and the next try opens afresh", async () => {
  fake(() => {});
  const db = sharedDb("t", 1, () => {}, 20);
  await assert.rejects(db.use(async d => d), /isn't answering/);
  fake(opens);
  assert.ok(await db.use(async d => d));
});
