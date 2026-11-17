/**
 * Pay at export, on this device. The rules live in shared/tiers.ts; this file
 * counts free LUTs per month and carries a gate from the export code to the
 * export sheet, which shows the plan offer instead of an error.
 *
 * Kinora renders on the device, so these checks are the honest line between
 * free and paid, not DRM: anything the server makes or sells is checked there.
 */
import type { ExportGate } from "@shared/tiers";

export class ExportGateError extends Error {
  constructor(readonly gate: ExportGate) { super(gate.reason); this.name = "ExportGateError"; }
}
export const isGate = (e: unknown): e is ExportGateError => e instanceof ExportGateError || (e as { name?: string })?.name === "ExportGateError";

const KEY = "kinora.lutQuota.v1";
const month = () => new Date().toISOString().slice(0, 7);

/** Free LUTs made this calendar month on this device. */
export function lutsUsed(): number {
  try {
    const j = JSON.parse(localStorage.getItem(KEY) || "null");
    return j && j.month === month() ? Number(j.n) || 0 : 0;
  } catch { return 0; }
}

export function countLut() {
  try { localStorage.setItem(KEY, JSON.stringify({ month: month(), n: lutsUsed() + 1 })); } catch { /* private mode */ }
  window.dispatchEvent(new Event("kinora:lut-quota"));
}
