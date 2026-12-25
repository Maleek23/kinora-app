/**
 * The colour worker: builds film simulator tables, look LUTs and look thumbnails
 * off the main thread, so opening a photo, picking a look or turning the camera's
 * look dial never freezes the screen. See colorworker.ts for the calling side.
 */
import { bakeHeadLut, bakeLut, filmTableFor, lutPixels, type CustomLut, type LabParams } from "./pipeline";
import { bakeFilmLut } from "./filmsim/sim";
import type { WorkerJob, WorkerReply, WorkerStarted } from "./colorworker";

type Scope = { onmessage: ((e: MessageEvent<WorkerJob>) => void) | null; postMessage(m: WorkerReply | WorkerStarted, transfer: Transferable[]): void };
const scope = self as unknown as Scope;

function run(job: WorkerJob): { reply: WorkerReply; transfer: Transferable[] } {
  if (job.kind === "bake") {
    const p = job.params as LabParams;
    const lut = bakeLut(p, job.custom, job.size);
    const head = job.head ? bakeHeadLut(p, job.custom, job.size) : null;
    // The film table, copied, for the main thread's own quick bakes (drafts, exports)
    const t = job.film ? filmTableFor(p) : null;
    const film = t ? { stock: t.stock, opts: t.opts, data: bakeFilmLut(t.stock, 33, t.opts).data.slice() } : null;
    const transfer: Transferable[] = [lut.buffer];
    if (head) transfer.push(head.buffer);
    if (film) transfer.push(film.data.buffer);
    return { reply: { id: job.id, ok: true, lut, head, film }, transfer };
  }
  const lut: CustomLut = { size: job.size, data: bakeLut(job.params as LabParams, job.custom, job.size), title: "thumb" };
  const px = lutPixels(job.px, lut);
  return { reply: { id: job.id, ok: true, px }, transfer: [px.buffer] };
}

scope.onmessage = e => {
  scope.postMessage({ id: e.data.id, started: true }, []); // proof of life: see colorworker.ts
  try {
    const { reply, transfer } = run(e.data);
    scope.postMessage(reply, transfer);
  } catch (err) {
    scope.postMessage({ id: e.data.id, ok: false, error: String((err as Error)?.message ?? err) }, []);
  }
};
