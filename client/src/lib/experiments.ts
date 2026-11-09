/**
 * A/B experiments in the browser. Config and the maths live in
 * shared/experiments.ts; the server says which experiments are on
 * (GET /api/experiments, from the EXPERIMENTS environment variable).
 *
 * - Visitors who ask not to be tracked (DNT/GPC), the offline preview build,
 *   and anyone before the config arrives get the default variant, and no
 *   event is sent.
 * - Otherwise the variant is a stable hash of the experiment and this
 *   browser's anonymous analytics ID, so it never changes between visits.
 * - useVariant() sends one experiment_exposure event the first time this
 *   browser is shown the experiment (any variant, including the default).
 */
import { useEffect } from "react";
import { EXPERIMENTS, assignVariant, defaultVariant, isExperimentId, type ExperimentId, type VariantOf } from "@shared/experiments";
import { anonId, isPreviewBuild, track, trackingRefused } from "./analytics";

let active: Set<ExperimentId> | null = null;
let loading: Promise<void> | null = null;

/** Experiments are off for this visitor: no tracking, or no server to ask. */
const optedOut = () => trackingRefused() || isPreviewBuild();

/** Fetch which experiments are on (once). Resolves after `timeoutMs` at most; a late answer still applies later. */
export function loadExperiments(timeoutMs = 400): Promise<void> {
  if (optedOut()) { active = new Set(); return Promise.resolve(); }
  loading ??= fetch("/api/experiments", { credentials: "same-origin" })
    .then(r => (r.ok ? r.json() : { active: [] }))
    .then((b: { active?: unknown[] }) => { active = new Set((b.active ?? []).filter(isExperimentId)); })
    .catch(() => { active = new Set(); });
  return Promise.race([loading, new Promise<void>(r => setTimeout(r, timeoutMs))]);
}

/** True when this visitor takes part in the experiment now. */
export function inExperiment(id: ExperimentId): boolean {
  return !optedOut() && !!active?.has(id);
}

/** The variant to show. Default unless the experiment is on and this visitor takes part. */
export function getVariant<K extends ExperimentId>(id: K): VariantOf<K> {
  return inExperiment(id) ? assignVariant(id, anonId()) : defaultVariant(id);
}

const EXPOSED_KEY = "kinora.exp.";
const exposedMemory = new Set<string>();
function exposeOnce(id: ExperimentId, variant: string) {
  try { if (localStorage.getItem(EXPOSED_KEY + id) === variant) return; } catch { /* memory only */ }
  if (exposedMemory.has(id)) return;
  exposedMemory.add(id);
  try { localStorage.setItem(EXPOSED_KEY + id, variant); } catch { /* memory only */ }
  track("experiment_exposure", { experiment: id, variant });
}

/** Variant for a component, with its exposure counted once per browser when it is shown. */
export function useVariant<K extends ExperimentId>(id: K): VariantOf<K> {
  const variant = getVariant(id);
  const on = inExperiment(id);
  useEffect(() => { if (on) exposeOnce(id, variant); }, [id, variant, on]);
  return variant;
}

export { EXPERIMENTS };
