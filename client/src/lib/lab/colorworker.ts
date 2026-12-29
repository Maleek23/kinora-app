/**
 * Off-main-thread colour work. Building a look's LUT (and, the first time a film
 * look is used, its film simulator table) takes from a few hundred milliseconds to
 * a few seconds on a phone; done here it no longer stops scrolling, sliders or the
 * camera. One worker serves everything through a small queue: the editor and the
 * camera go first, thumbnails fill the gaps. Without workers (tests, very old
 * browsers) the same work runs here, one job per task.
 */
import { bakeHeadLut, bakeLut, filmTableFor, filmTableReady, lutPixels, type CustomLut, type LabParams } from "./pipeline";
import { primeFilmLut, type FilmOptions, type FilmStockId } from "./filmsim/sim";

export type WorkerJob =
  | { id: number; kind: "bake"; params: LabParams; custom: CustomLut | null; size: number; head: boolean; film: boolean }
  | { id: number; kind: "thumb"; params: LabParams; custom: CustomLut | null; size: number; px: Uint8ClampedArray };
export type WorkerReply =
  | { id: number; ok: true; lut: Float32Array; head: Float32Array | null; film: { stock: FilmStockId; opts?: FilmOptions; data: Float32Array } | null }
  | { id: number; ok: true; px: Uint8ClampedArray }
  | { id: number; ok: false; error: string };

type Job = { job: WorkerJob; high: boolean; slot?: string; signal?: AbortSignal; resolve: (r: WorkerReply) => void; reject: (e: Error) => void };
const queue: Job[] = [];
let worker: Worker | null | undefined, busy: Job | null = null, nextId = 1;

/** Rejection for work that was replaced or no longer wanted (callers ignore it). */
class Cancelled extends Error { name = "AbortError"; }
const cancelled = () => new Cancelled("cancelled");

function getWorker(): Worker | null {
  if (worker !== undefined) return worker;
  try {
    worker = typeof Worker === "undefined" ? null : new Worker(new URL("./color.worker.ts", import.meta.url), { type: "module" });
  } catch { worker = null; }
  if (worker) {
    worker.onmessage = (e: MessageEvent<WorkerReply>) => finish(e.data);
    // A worker that fails to load: do the work here from now on
    worker.onerror = () => { worker?.terminate(); worker = null; const j = busy; busy = null; if (j) queue.unshift(j); pump(); };
  }
  return worker;
}

function finish(r: WorkerReply) {
  const j = busy; busy = null;
  if (j && j.job.id === r.id) {
    if (r.ok) j.resolve(r); else j.reject(new Error(r.error));
  }
  pump();
}

/** Same work, on this thread (no worker available). */
function runHere(job: WorkerJob): WorkerReply {
  if (job.kind === "bake") {
    const lut = bakeLut(job.params, job.custom, job.size);
    return { id: job.id, ok: true, lut, head: job.head ? bakeHeadLut(job.params, job.custom, job.size) : null, film: null };
  }
  const lut: CustomLut = { size: job.size, data: bakeLut(job.params, job.custom, job.size), title: "thumb" };
  return { id: job.id, ok: true, px: lutPixels(job.px, lut) };
}

function pump() {
  if (busy) return;
  // Drop work nobody is waiting for any more
  for (let i = queue.length - 1; i >= 0; i--) if (queue[i].signal?.aborted) { queue[i].reject(cancelled()); queue.splice(i, 1); }
  const i = queue.findIndex(j => j.high);
  const j = i >= 0 ? queue.splice(i, 1)[0] : queue.shift();
  if (!j) return;
  busy = j;
  const w = getWorker();
  if (w) { w.postMessage(j.job); return; }
  setTimeout(() => {
    try { finish(runHere(j.job)); }
    catch (e) { finish({ id: j.job.id, ok: false, error: String((e as Error)?.message ?? e) }); }
  }, 0);
}

function submit(job: WorkerJob, o: { high: boolean; slot?: string; signal?: AbortSignal }): Promise<WorkerReply> {
  return new Promise((resolve, reject) => {
    if (o.signal?.aborted) { reject(cancelled()); return; }
    // A newer request for the same slot (the editor's preview, the camera's look) replaces a queued one
    if (o.slot) for (let i = queue.length - 1; i >= 0; i--) if (queue[i].slot === o.slot) { queue[i].reject(cancelled()); queue.splice(i, 1); }
    queue.push({ job, high: o.high, slot: o.slot, signal: o.signal, resolve, reject });
    pump();
  });
}

/**
 * A look's LUT (and headroom LUT) baked off the main thread. If this thread
 * doesn't have the look's film table yet, the worker sends it along so quick
 * bakes here (slider drafts, exports) don't have to build it again.
 */
export async function bakeLutAsync(params: LabParams, custom: CustomLut | null, size: number,
  o: { head?: boolean; slot?: string; signal?: AbortSignal } = {}): Promise<{ lut: Float32Array; head: Float32Array | null }> {
  const film = !filmTableReady(params);
  const r = await submit({ id: nextId++, kind: "bake", params, custom, size, head: !!o.head, film }, { high: true, slot: o.slot, signal: o.signal });
  if (!r.ok || !("lut" in r)) throw new Error("bake failed");
  if (r.film) primeFilmLut(r.film.stock, 33, r.film.opts, r.film.data);
  return { lut: r.lut, head: r.head };
}

/** Make sure this thread has the edit's film table (built in the worker if missing). */
export async function ensureFilmTable(params: LabParams, signal?: AbortSignal): Promise<void> {
  if (!filmTableFor(params) || filmTableReady(params)) return;
  await bakeLutAsync(params, null, 2, { signal });
}

/**
 * ensureFilmTable with a bound, for callers that must not hang (exports).
 * The pre-warm is an optimisation only: the synchronous bakes build a missing
 * table inline (bakeLut's prepareLook), so proceeding without it costs time,
 * not correctness. The queue above recovers only through worker.onerror —
 * a worker that never answers and never errors (a module worker whose load
 * failed silently, as WebKit does for some bad worker URLs) would leave the
 * await pending forever and the export button stuck at 0% with no error.
 * After the bound, proceed and let the bakes do the work on this thread.
 */
export async function ensureFilmTableBounded(params: LabParams, ms = 2500, signal?: AbortSignal): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      ensureFilmTable(params, signal),
      new Promise<void>(res => { timer = setTimeout(res, ms); }),
    ]);
  } finally { if (timer) clearTimeout(timer); }
}

/** A small photo (RGBA) through a look's colour, rendered in the worker. Low priority. */
export async function lookPixelsAsync(px: { data: Uint8ClampedArray; width: number; height: number }, params: LabParams,
  custom: CustomLut | null, size: number, signal?: AbortSignal): Promise<Uint8ClampedArray> {
  const r = await submit({ id: nextId++, kind: "thumb", params, custom, size, px: px.data.slice() }, { high: false, signal });
  if (!r.ok || !("px" in r)) throw new Error("thumb failed");
  return r.px;
}
