/**
 * Kinora plans and entitlements: the single source of truth.
 *
 * Server checks (LUT generation, saved LUTs, Check/Repair, checkout) and client
 * checks (Develop, Print Lab, Look Lab, export) both read this table, so a plan
 * change happens here and nowhere else. Prices are display copy only: the
 * amount actually charged comes from the Stripe Price IDs in the environment
 * (see BILLING_PLANS and docs/STRIPE_SETUP.md).
 *
 * Older accounts may still store "creator" or "studio". normalizeTier() maps
 * them: creator -> plus, studio -> pro (Studio never shipped its features).
 */

export type TierType = "free" | "plus" | "pro";
export const TIERS: TierType[] = ["free", "plus", "pro"];

/** Stored tier names from earlier pricing, kept readable forever. */
const LEGACY_TIERS: Record<string, TierType> = { creator: "plus", studio: "pro" };

/** Any stored or requested tier string -> a current tier. Unknown values are Free. */
export function normalizeTier(tier: string | null | undefined): TierType {
  const t = (tier || "free").toLowerCase();
  if (t === "free" || t === "plus" || t === "pro") return t;
  return LEGACY_TIERS[t] ?? "free";
}

/** Plan order, for "this plan or higher" checks. */
export const TIER_RANK: Record<TierType, number> = { free: 0, plus: 1, pro: 2 };
export function tierAtLeast(tier: string | null | undefined, required: TierType): boolean {
  return TIER_RANK[normalizeTier(tier)] >= TIER_RANK[required];
}

export type LutFormat = "cube" | "3dl" | "lut" | "look" | "xmp" | "dctl";

export interface TierLimits {
  name: TierType;
  displayName: string;
  tagline: string;
  /** Display prices in USD. Checkout charges whatever the Stripe Price ID says. */
  priceMonthly: number;
  priceYearly: number;
  price: string;
  // --- server-enforced (LUT solver, saved LUTs, tools)
  gridSizes: Array<17 | 33 | 65>;
  formats: LutFormat[];
  /** LUTs a month from the server LUT builder; -1 = unlimited. */
  monthlyLuts: number;
  maxPresets: number; // -1 = unlimited
  hasAnalyzer: boolean;
  hasOptimizer: boolean;
  batchProcessing: boolean;
  folderOrganization: boolean;
  priorityQueue: boolean;
  prioritySupport: boolean;
  // --- Kinora app entitlements (client-enforced behind VITE_ENFORCE_ENTITLEMENTS)
  lookLibrary: "starter" | "full";
  /** Longest edge of a photo export in pixels; 0 = full resolution. */
  maxExportLongEdge: number;
  deepExport: boolean; // 16-bit TIFF and tiled export
  printLab: "preview" | "full";
  /** Look Lab looks a month; -1 = unlimited. */
  lookLabPerMonth: number;
  /** Longest video export in seconds; -1 = unlimited. */
  videoMaxSeconds: number;
  video4k: boolean;
  logExports: boolean; // log, DaVinci Wide Gamut and 65-cube exports
  resolvePacks: boolean; // Resolve node kit, DWG and Cine Print packs included
  appStocks: "three" | "all";
  logCapture: boolean;
  features: string[];
  // --- legacy flags kept so existing callers keep compiling
  customBranding: boolean;
  teamSharing: boolean;
  aiGrading: boolean;
  communityPresetsReadOnly: boolean;
  communityPresetsWrite: boolean;
  lightroomPresets: boolean;
}

export const TIER_CONFIG: Record<TierType, TierLimits> = {
  free: {
    name: "free",
    displayName: "Free",
    tagline: "Develop in your browser",
    priceMonthly: 0,
    priceYearly: 0,
    price: "$0",
    gridSizes: [17, 33],
    formats: ["cube"],
    monthlyLuts: 3,
    maxPresets: 3,
    hasAnalyzer: false,
    hasOptimizer: false,
    batchProcessing: false,
    folderOrganization: false,
    priorityQueue: false,
    prioritySupport: false,
    lookLibrary: "starter",
    maxExportLongEdge: 2048,
    deepExport: false,
    printLab: "preview",
    lookLabPerMonth: 1,
    videoMaxSeconds: 15,
    video4k: false,
    logExports: false,
    resolvePacks: false,
    appStocks: "three",
    logCapture: false,
    features: [
      "Develop with 24 starter looks",
      "2K photo export, no watermark",
      "3 Rec.709 LUTs a month (33³ .cube)",
      "Print Lab preview",
      "Video up to 15 s at 1080p",
      "Save 3 LUTs",
    ],
    customBranding: false,
    teamSharing: false,
    aiGrading: false,
    communityPresetsReadOnly: true,
    communityPresetsWrite: false,
    lightroomPresets: false,
  },
  plus: {
    name: "plus",
    displayName: "Plus",
    tagline: "Every look, full resolution",
    priceMonthly: 4.99,
    priceYearly: 39.99,
    price: "$4.99/mo or $39.99/yr",
    gridSizes: [17, 33],
    formats: ["cube", "3dl", "look"],
    monthlyLuts: -1,
    maxPresets: 30,
    hasAnalyzer: false,
    hasOptimizer: false,
    batchProcessing: false,
    folderOrganization: true,
    priorityQueue: true,
    prioritySupport: false,
    lookLibrary: "full",
    maxExportLongEdge: 0,
    deepExport: true,
    printLab: "full",
    lookLabPerMonth: -1,
    videoMaxSeconds: 180,
    video4k: true,
    logExports: false,
    resolvePacks: false,
    appStocks: "all",
    logCapture: false,
    features: [
      "The full look library and Print Lab",
      "Full-resolution, 16-bit TIFF and tiled exports",
      "Unlimited 33³ LUTs and Look Lab",
      "Video up to 3 minutes, 4K",
      "All stocks and RAW in the iPhone app",
      "Save 30 LUTs",
    ],
    customBranding: false,
    teamSharing: false,
    aiGrading: false,
    communityPresetsReadOnly: true,
    communityPresetsWrite: false,
    lightroomPresets: true,
  },
  pro: {
    name: "pro",
    displayName: "Pro",
    tagline: "For Resolve and log workflows",
    priceMonthly: 9.99,
    priceYearly: 79,
    price: "$9.99/mo or $79/yr",
    gridSizes: [17, 33, 65],
    formats: ["cube", "3dl", "lut", "look", "xmp", "dctl"],
    monthlyLuts: -1,
    maxPresets: -1,
    hasAnalyzer: true,
    hasOptimizer: true,
    batchProcessing: true,
    folderOrganization: true,
    priorityQueue: true,
    prioritySupport: true,
    lookLibrary: "full",
    maxExportLongEdge: 0,
    deepExport: true,
    printLab: "full",
    lookLabPerMonth: -1,
    videoMaxSeconds: -1,
    video4k: true,
    logExports: true,
    resolvePacks: true,
    appStocks: "all",
    logCapture: true,
    features: [
      "Everything in Plus",
      "65³ LUTs, log and DaVinci Wide Gamut exports, .dctl",
      "Resolve node kit, Resolve & DJI and Cine Print packs included",
      "Check and Repair tools, batch export",
      "Unlimited video length and saved LUTs",
      "Log capture in the iPhone app",
    ],
    customBranding: false,
    teamSharing: false,
    aiGrading: false,
    communityPresetsReadOnly: true,
    communityPresetsWrite: true,
    lightroomPresets: true,
  },
};

/** Annual saving vs 12 monthly payments, as a whole percent. */
export function annualSavingPercent(tier: TierType): number {
  const t = TIER_CONFIG[tier];
  if (!t.priceMonthly) return 0;
  return Math.round((1 - t.priceYearly / (t.priceMonthly * 12)) * 100);
}

// ---------------------------------------------------------------- billing plans

export type BillingInterval = "month" | "year";
export type BillingPlanId = "plus_monthly" | "plus_yearly" | "pro_monthly" | "pro_yearly";

export interface BillingPlan {
  id: BillingPlanId;
  tier: Exclude<TierType, "free">;
  interval: BillingInterval;
  /** Environment variable holding the Stripe Price ID (price_...). */
  envVar: string;
}

export const BILLING_PLANS: Record<BillingPlanId, BillingPlan> = {
  plus_monthly: { id: "plus_monthly", tier: "plus", interval: "month", envVar: "STRIPE_PRICE_PLUS_MONTHLY" },
  plus_yearly: { id: "plus_yearly", tier: "plus", interval: "year", envVar: "STRIPE_PRICE_PLUS_YEARLY" },
  pro_monthly: { id: "pro_monthly", tier: "pro", interval: "month", envVar: "STRIPE_PRICE_PRO_MONTHLY" },
  pro_yearly: { id: "pro_yearly", tier: "pro", interval: "year", envVar: "STRIPE_PRICE_PRO_YEARLY" },
};

export function billingPlanFor(tier: TierType, interval: BillingInterval): BillingPlan | null {
  if (tier === "free") return null;
  return BILLING_PLANS[`${tier}_${interval === "year" ? "yearly" : "monthly"}` as BillingPlanId];
}

/** One-time web purchases. Not wired to checkout yet; listed for the Plans page and Stripe setup. */
export const ONE_TIME_PRODUCTS = [
  { id: "pack_starter", name: "Resolve & DJI Starter pack", price: 24, envVar: "STRIPE_PRICE_PACK_STARTER" },
  { id: "pack_cine", name: "Cine Print 240-cube pack", price: 49, envVar: "STRIPE_PRICE_PACK_CINE" },
  { id: "pro_lifetime", name: "Founder Pro lifetime (first 250, web only)", price: 149, envVar: "STRIPE_PRICE_PRO_LIFETIME" },
] as const;

// ---------------------------------------------------------------- helpers

export function getTierLimits(tier: string): TierLimits {
  return TIER_CONFIG[normalizeTier(tier)];
}

export function canUseGridSize(tier: string, gridSize: number): boolean {
  return getTierLimits(tier).gridSizes.includes(gridSize as 17 | 33 | 65);
}

export function canUseFormat(tier: string, format: string): boolean {
  return getTierLimits(tier).formats.includes(format.replace(/^\./, "") as LutFormat);
}

export function canUseBatchProcessing(tier: string): boolean {
  return getTierLimits(tier).batchProcessing;
}

export function getMaxPresets(tier: string): number {
  return getTierLimits(tier).maxPresets;
}

export function hasUnlimitedPresets(tier: string): boolean {
  return getMaxPresets(tier) === -1;
}

export function canSaveMorePresets(tier: string, currentCount: number): boolean {
  const max = getMaxPresets(tier);
  return max === -1 || currentCount < max;
}

export function canUseAnalyzer(tier: string): boolean {
  return getTierLimits(tier).hasAnalyzer;
}

export function canUseOptimizer(tier: string): boolean {
  return getTierLimits(tier).hasOptimizer;
}

export function getTierDisplayName(tier: string): string {
  return getTierLimits(tier).displayName;
}

export function getUpgradeMessage(feature: string, currentTier: string): string {
  const messages: Record<string, string> = {
    gridSize: "65³ LUTs come with Pro.",
    format: ".3dl and .look come with Plus; .lut, .xmp and .dctl with Pro.",
    batch: "Batch export comes with Pro.",
    presets: `You've saved ${getMaxPresets(currentTier)} LUTs, the limit on ${getTierDisplayName(currentTier)}. Plus saves 30; Pro saves unlimited.`,
    analyzer: "Check (LUT analysis) comes with Pro.",
    optimizer: "Repair (LUT optimizer) comes with Pro.",
  };
  return messages[feature] || "This comes with a paid plan.";
}
