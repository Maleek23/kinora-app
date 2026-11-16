/**
 * First-party A/B experiments.
 *
 * Each experiment lives here in typed config, so a variant can't be misspelt
 * anywhere in the app. All are OFF by default. Turn one on with
 * `enabled: true` below (ships with the next deploy) or, without a code
 * change, with the server's EXPERIMENTS environment variable:
 *
 *   EXPERIMENTS=landing_headline,plans_billing_default    (comma-separated ids; "all" turns every one on)
 *   EXPERIMENTS_OFF=landing_cta                           (forces one off, wins over both)
 *
 * Assignment: a stable hash of (experiment id, the anonymous analytics id)
 * picks the variant, so a browser keeps its variant across visits without any
 * cookie or server state. Visitors who ask not to be tracked (Do Not Track or
 * Global Privacy Control) always get the default variant and send nothing.
 *
 * Measurement: the first time a variant is shown, the browser sends one
 * `experiment_exposure` event (experiment + variant) through the normal
 * analytics endpoint. A conversion is an exposed browser that later sends the
 * experiment's `conversion` event. /admin shows exposures, conversions, rate
 * and a two-proportion z-test against the default variant.
 */
import type { AnalyticsEventName } from "./schema";

export interface ExperimentDef<V extends string = string> {
  /** Shown in /admin. */
  title: string;
  hypothesis: string;
  /** First variant is the default (control): what everyone sees when the experiment is off. */
  variants: readonly [V, ...V[]];
  /** Optional weights, same order as variants; equal split when omitted. */
  weights?: readonly number[];
  /** The analytics event that counts as a conversion for this experiment. */
  conversion: AnalyticsEventName;
  /** Code default. The EXPERIMENTS / EXPERIMENTS_OFF env vars override it on the server. */
  enabled: boolean;
}

export const EXPERIMENTS = {
  landing_headline: {
    title: "Landing headline",
    hypothesis: "A concrete, benefit-led headline gets more visitors into Develop than the poetic one.",
    variants: ["control", "benefit"],
    conversion: "open_kinora_click",
    enabled: false,
  },
  landing_cta: {
    title: "Landing primary button",
    hypothesis: "\"Try it on your photo\" feels like less of a commitment than \"Develop a photo, free\" and gets more clicks.",
    variants: ["control", "try_it"],
    conversion: "open_kinora_click",
    enabled: false,
  },
  plans_billing_default: {
    title: "Plans: yearly-first vs monthly-first",
    hypothesis: "Preselecting monthly (lower sticker price) starts more checkouts than preselecting yearly. Watch revenue per checkout too.",
    variants: ["yearly_first", "monthly_first"],
    conversion: "checkout_start",
    enabled: false,
  },
} as const satisfies Record<string, ExperimentDef>;

export type ExperimentId = keyof typeof EXPERIMENTS;
export type VariantOf<K extends ExperimentId> = (typeof EXPERIMENTS)[K]["variants"][number];
export const EXPERIMENT_IDS = Object.keys(EXPERIMENTS) as ExperimentId[];

/** The copy each variant shows. Kept next to the config so /admin and the app agree. */
export const EXPERIMENT_COPY = {
  landing_headline: { control: "Every frame, developed through film.", benefit: "Film colour modelled on real stocks, for your photos and footage." },
  landing_cta: { control: "Develop a photo, free", try_it: "Try it on your photo" },
} as const;

export const isExperimentId = (v: unknown): v is ExperimentId => typeof v === "string" && (EXPERIMENT_IDS as string[]).includes(v);
export const isVariantOf = (id: ExperimentId, v: unknown): boolean => typeof v === "string" && (EXPERIMENTS[id].variants as readonly string[]).includes(v);
export const defaultVariant = <K extends ExperimentId>(id: K): VariantOf<K> => EXPERIMENTS[id].variants[0] as VariantOf<K>;

/** Which experiments are on, from the code defaults and the two environment variables. */
export function activeExperiments(env: { EXPERIMENTS?: string; EXPERIMENTS_OFF?: string } = {}): ExperimentId[] {
  const list = (v?: string) => (v ?? "").split(",").map(s => s.trim()).filter(Boolean);
  const on = new Set(list(env.EXPERIMENTS));
  const off = new Set(list(env.EXPERIMENTS_OFF));
  return EXPERIMENT_IDS.filter(id => !off.has(id) && (EXPERIMENTS[id].enabled || on.has(id) || on.has("all")));
}

/**
 * FNV-1a, 32-bit, then MurmurHash3's final mix so IDs that differ only in
 * their last characters still land far apart. Small, fast and the same in
 * every browser and on the server. Changing it reshuffles every visitor.
 */
export function hash32(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  h ^= h >>> 16; h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}

/** Deterministic variant for this anonymous id. The experiment id is part of the hash, so experiments split independently. */
export function assignVariant<K extends ExperimentId>(id: K, anonId: string): VariantOf<K> {
  const def: ExperimentDef = EXPERIMENTS[id];
  const weights = def.weights && def.weights.length === def.variants.length ? def.weights : def.variants.map(() => 1);
  const total = weights.reduce((a, b) => a + b, 0);
  const x = (hash32(`${id}:${anonId}`) / 0x100000000) * total;
  let acc = 0;
  for (let i = 0; i < def.variants.length; i++) {
    acc += weights[i];
    if (x < acc) return def.variants[i] as VariantOf<K>;
  }
  return def.variants[def.variants.length - 1] as VariantOf<K>;
}

// ---------------------------------------------------------------- statistics

/** Standard normal CDF (Abramowitz & Stegun 7.1.26 via erf; error < 1.5e-7). */
export function normalCdf(z: number): number {
  const t = 1 / (1 + 0.3275911 * Math.abs(z) / Math.SQRT2);
  const y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-(z * z) / 2);
  return z >= 0 ? (1 + y) / 2 : (1 - y) / 2;
}

/** Below these, /admin says "not enough data yet" instead of a verdict. */
export const MIN_EXPOSURES_PER_ARM = 200;
export const MIN_CONVERSIONS_PER_ARM = 10;

export type Comparison =
  | { status: "not_enough_data"; needExposures: number; needConversions: number }
  | { status: "ok"; lift: number; z: number; pValue: number; significant: boolean; winner: "variant" | "control" | null };

/**
 * Two-proportion z-test (pooled), two-sided, variant B against control A.
 * `lift` is relative: (rateB - rateA) / rateA. Significant at p < 0.05.
 * No peeking correction: decide the sample size up front and read the verdict once.
 */
export function compareProportions(convA: number, nA: number, convB: number, nB: number, alpha = 0.05): Comparison {
  const needExposures = Math.max(0, MIN_EXPOSURES_PER_ARM - Math.min(nA, nB));
  const needConversions = Math.max(0, MIN_CONVERSIONS_PER_ARM - Math.min(convA, convB));
  if (needExposures > 0 || needConversions > 0) return { status: "not_enough_data", needExposures, needConversions };
  const pA = convA / nA, pB = convB / nB;
  const pooled = (convA + convB) / (nA + nB);
  const se = Math.sqrt(pooled * (1 - pooled) * (1 / nA + 1 / nB));
  const z = se === 0 ? 0 : (pB - pA) / se;
  const pValue = 2 * (1 - normalCdf(Math.abs(z)));
  const significant = pValue < alpha;
  return { status: "ok", lift: pA === 0 ? 0 : (pB - pA) / pA, z, pValue, significant, winner: significant ? (pB > pA ? "variant" : "control") : null };
}

/** Rough visitors needed per arm to detect a relative lift (80% power, alpha 0.05), for planning. */
export function sampleSizePerArm(baseRate: number, relativeLift: number): number {
  const p1 = baseRate, p2 = baseRate * (1 + relativeLift);
  const pBar = (p1 + p2) / 2;
  const zA = 1.959964, zB = 0.841621;
  const n = ((zA * Math.sqrt(2 * pBar * (1 - pBar)) + zB * Math.sqrt(p1 * (1 - p1) + p2 * (1 - p2))) ** 2) / ((p2 - p1) ** 2);
  return Math.ceil(n);
}
