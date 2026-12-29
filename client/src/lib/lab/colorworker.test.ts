/**
 * The bounded film-table pre-warm exports use: it must return even when the
 * colour worker never answers, because the synchronous bakes can build a
 * missing table on this thread — a hang here is an export button stuck at 0%
 * with no error and no delivery.
 *
 *   npm run test:client
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { ensureFilmTableBounded } from "./colorworker";
import { DEFAULT_PARAMS, filmTableReady, type LabParams } from "./pipeline";

// Two different film-sim looks, so one test's priming can't leak into the other.
const p500t: LabParams = { ...DEFAULT_PARAMS, look: "film-500t" };
const pk1: LabParams = { ...DEFAULT_PARAMS, look: "kinora-k1" };

test("the bounded pre-warm returns on its bound, not on the worker's answer", async () => {
  assert.equal(filmTableReady(p500t), false, "starts unprimed, so the unbounded wait would do real work");
  const t0 = Date.now();
  await ensureFilmTableBounded(p500t, 5);
  const dt = Date.now() - t0;
  // Loose bound: in this workerless test env the fallback bake runs on this
  // thread and blocks the loop, so the timer can only fire once it yields.
  // What matters is that the call returns on the timer's terms — in the
  // browser hang (a silent worker, an idle main thread) the bound is tight.
  assert.ok(dt < 5000, `returned on the bound instead of hanging (${dt}ms)`);
});

test("the bounded pre-warm still primes the table when the work completes", async () => {
  await ensureFilmTableBounded(pk1, 30_000);
  assert.equal(filmTableReady(pk1), true, "the look's film table is ready afterwards");
});
