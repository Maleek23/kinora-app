import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_PARAMS } from "./pipeline";

// A stand-in for the browser's Worker whose instances can die without a word, as iOS's do
type Mode = "ok" | "silent" | "stall";
const made: FakeWorker[] = [];
let modes: Mode[] = [];
class FakeWorker {
  onmessage: ((e: { data: unknown }) => void) | null = null;
  onerror: (() => void) | null = null;
  dead = false;
  mode: Mode;
  constructor() { this.mode = modes.shift() ?? "ok"; made.push(this); }
  terminate() { this.dead = true; }
  postMessage(job: { id: number; size: number }) {
    if (this.mode === "silent") return;
    queueMicrotask(() => {
      this.onmessage?.({ data: { id: job.id, started: true } });
      if (this.mode === "stall") return;
      this.onmessage?.({ data: { id: job.id, ok: true, lut: new Float32Array(job.size ** 3 * 3), head: null, film: null } });
    });
  }
}
(globalThis as unknown as { Worker: unknown }).Worker = FakeWorker;
const { bakeLutAsync, WORKER_WAIT } = await import("./colorworker");
Object.assign(WORKER_WAIT, { load: 60, start: 40, job: 60 });
const bake = () => bakeLutAsync({ ...DEFAULT_PARAMS, look: "none" }, null, 5);

test("a worker that dies between jobs is replaced and the job still finishes", async () => {
  modes = ["ok", "ok"];
  assert.equal((await bake()).lut.length, 375);
  made[0].mode = "silent"; // iOS ended it: no error, no reply
  assert.equal((await bake()).lut.length, 375);
  assert.equal(made.length, 2);
  assert.equal(made[0].dead, true);
});

test("a worker that dies in the middle of a job is replaced", async () => {
  made[1].mode = "stall";
  modes = ["ok"];
  assert.equal((await bake()).lut.length, 375);
  assert.equal(made.length, 3);
});

test("work queued behind a dead worker is not lost", async () => {
  made[2].mode = "silent"; modes = ["ok"];
  const all = await Promise.all([bake(), bake(), bake()]);
  assert.equal(all.length, 3);
});

test("a replacement that never loads hands the work to this thread", async () => {
  made[made.length - 1].mode = "silent"; modes = ["silent"];
  assert.equal((await bake()).lut.length, 375);
  const n = made.length;
  assert.equal((await bake()).lut.length, 375);
  assert.equal(made.length, n, "no more workers are started");
});
