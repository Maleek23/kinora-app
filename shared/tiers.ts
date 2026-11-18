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

/** Looks in Free's starter set. */
export const STARTER_LOOK_COUNT = 24;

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
  /** Shared rolls you can host at once (joining is always free); -1 = unlimited. */
  sharedRolls: number;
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
    tagline: "Every look and tool, free to try",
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
    lookLibrary: "full", // pay at export: every look and tool is free to use; plans unlock the files
    // Photo and video quality is never paywalled: every plan exports full resolution, 16-bit, any length, 4K
    maxExportLongEdge: 0,
    deepExport: true,
    printLab: "preview",
    lookLabPerMonth: 1,
    videoMaxSeconds: -1,
    video4k: true,
    logExports: false,
    resolvePacks: false,
    appStocks: "three",
    logCapture: false,
    sharedRolls: 1,
    features: [
      "Every look, grade and texture tool in Develop",
      "Full-resolution, 16-bit photo export, no watermark",
      "Video export at full quality, any length, up to 4K",
      "3 Rec.709 LUTs a month (33³ .cube)",
      "Save 3 LUTs",
      "Shared rolls: join any, host one at a time",
      "Shared rolls: join any, host one at a time",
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
    tagline: "Unlimited LUTs and Look Lab",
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
    videoMaxSeconds: -1,
    video4k: true,
    logExports: false,
    resolvePacks: false,
    appStocks: "all",
    logCapture: false,
    sharedRolls: -1,
    features: [
      "Unlimited 33³ LUTs and Look Lab",
      ".3dl and .look LUTs",
      "Print Lab exports",
      "All stocks and RAW in the iPhone app",
      "Save 30 LUTs",
      "Host as many shared rolls as you like",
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
    priceYearly: 79.99,
    price: "$9.99/mo or $79.99/yr",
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
    sharedRolls: -1,
    features: [
      "Everything in Plus",
      "65³ LUTs, log and DaVinci Wide Gamut exports, .dctl",
      "Resolve node kit, Resolve & DJI and Cine Print packs included",
      "Check and Repair tools",
      "Unlimited saved LUTs",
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

/**
 * The one USD price formatter: whole dollars without cents ("$149"), anything
 * else with two decimals ("$79.99"). Every displayed price goes through this.
 */
export function formatUsd(amount: number): string {
  return Number.isInteger(amount) ? `$${amount}` : `$${amount.toFixed(2)}`;
}

/** "$4.99/mo or $39.99/yr", derived from the numbers so it can't drift. */
export function tierPriceLabel(t: Pick<TierLimits, "priceMonthly" | "priceYearly">): string {
  return t.priceMonthly ? `${formatUsd(t.priceMonthly)}/mo or ${formatUsd(t.priceYearly)}/yr` : "Free";
}

/**
 * Annual saving vs 12 monthly payments, as a whole percent, rounded down so
 * the copy never overstates it (Plus 33, Pro 33). Always computed from USD.
 */
export function annualSavingPercent(tier: TierType): number {
  const t = TIER_CONFIG[tier];
  if (!t.priceMonthly) return 0;
  const m = t.priceMonthly;
  return Math.floor(((12 * m - t.priceYearly) / (12 * m)) * 100 + 1e-9);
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

// ---------------------------------------------------------------- one-time web purchases

export type ProductId = "pack_starter" | "pack_cineprint" | "pro_lifetime";
export const PRODUCT_IDS: ProductId[] = ["pack_starter", "pack_cineprint", "pro_lifetime"];

/** One downloadable zip of a pack, as the server's pack cache stores it. */
export interface PackFile {
  /** URL-safe id, used in /api/downloads/:product/:file. */
  id: string;
  /** File name in the pack cache (PACKS_DIR). */
  file: string;
  label: string;
  /** For the download list: who this file is for. */
  hint: string;
  /** Approximate zipped size in MB, from the last build (display only). */
  sizeMb: number;
}

export interface OneTimeProduct {
  id: ProductId;
  name: string;
  short: string;
  /** Display price in USD. Checkout charges the Stripe Price ID in `envVar`. */
  price: number;
  envVar: string;
  /** Older variable names still read, so an existing setup keeps working. */
  legacyEnvVars: string[];
  kind: "pack" | "lifetime";
  /** Which half of `npm run packs` builds this product's files. */
  build?: "resolve" | "cineprint";
  files: PackFile[];
  /** What's inside, for the pack cards. Only facts the pack builder produces. */
  inside: string[];
  cameras: string;
}

export const ONE_TIME: Record<ProductId, OneTimeProduct> = {
  pack_starter: {
    id: "pack_starter",
    name: "Resolve & DJI Starter pack",
    short: "Starter pack",
    price: 24.99,
    envVar: "STRIPE_PRICE_PACK_STARTER",
    legacyEnvVars: [],
    kind: "pack",
    build: "resolve",
    files: [
      { id: "resolve", file: "Kinora-Resolve-Pack.zip", label: "Resolve pack", hint: "Blackmagic Film Gen 5, Sony S-Log3, ARRI LogC3, DaVinci Intermediate and DWG Color Managed", sizeMb: 116 },
      { id: "dji", file: "Kinora-DJI-Action5-Pack.zip", label: "DJI pack", hint: "DJI D-Log M after DJI's own LUT (Simple and DWG Color Managed), or DJI Normal mode", sizeMb: 91 },
    ],
    inside: [
      "13 Kinora film looks as 65-point .cube LUTs",
      "Folders per camera, plus DWG Color Managed versions",
      "A READ ME with Resolve setup and the measured accuracy of every cube",
    ],
    cameras: "Blackmagic (BRAW, Film Gen 5), Sony S-Log3, ARRI LogC3, DJI D-Log M and DJI Normal, any camera through DaVinci Wide Gamut",
  },
  pack_cineprint: {
    id: "pack_cineprint",
    name: "Cine Print pack",
    short: "Cine Print pack",
    price: 49.99,
    envVar: "STRIPE_PRICE_PACK_CINEPRINT",
    legacyEnvVars: ["STRIPE_PRICE_PACK_CINE"],
    kind: "pack",
    build: "cineprint",
    files: [
      { id: "rec709", file: "Kinora-Cine-Print-Pack-Rec709.zip", label: "Rec.709 video", hint: "Phones, DJI Normal mode, any Rec.709 clip, any editor", sizeMb: 79 },
      { id: "apple-log", file: "Kinora-Cine-Print-Pack-Apple-Log.zip", label: "Apple Log (iPhone)", hint: "iPhone 15 Pro and later in Apple Log", sizeMb: 76 },
      { id: "dji-dlogm", file: "Kinora-Cine-Print-Pack-DJI-D-Log-M.zip", label: "DJI D-Log M", hint: "After DJI's own D-Log M to Rec.709 LUT", sizeMb: 80 },
      { id: "davinci-intermediate", file: "Kinora-Cine-Print-Pack-DaVinci-Intermediate.zip", label: "DaVinci Intermediate", hint: "Any camera after a Color Space Transform, Resolve Simple project", sizeMb: 50 },
      { id: "dwg", file: "Kinora-Cine-Print-Pack-DWG-Color-Managed.zip", label: "DWG Color Managed", hint: "Resolve Color Managed project with a DWG timeline", sizeMb: 48 },
      { id: "all", file: "Kinora-Cine-Print-Pack.zip", label: "Everything", hint: "All five inputs in one zip", sizeMb: 326 },
    ],
    inside: [
      "24 negative × print × process looks, 240 .cube files",
      "Each look for 5 inputs, at 65 points (grading) and 33 points (monitoring)",
      "A contact sheet and a READ ME with measured accuracy",
    ],
    cameras: "iPhone (normal video and Apple Log), DJI D-Log M and Normal, any camera in Resolve through DaVinci Wide Gamut",
  },
  pro_lifetime: {
    id: "pro_lifetime",
    name: "Founder Pro lifetime",
    short: "Founder lifetime",
    price: 149,
    envVar: "STRIPE_PRICE_LIFETIME",
    legacyEnvVars: ["STRIPE_PRICE_PRO_LIFETIME"],
    kind: "lifetime",
    files: [],
    inside: [
      "Pro for the life of Kinora, paid once",
      "Both LUT packs included, and future Pro features",
      "First 250 buyers, on the web only",
    ],
    cameras: "Everything Pro covers",
  },
};

/** Older callers read a list. */
export const ONE_TIME_PRODUCTS = PRODUCT_IDS.map(id => ONE_TIME[id]);

export function isProductId(v: unknown): v is ProductId {
  return typeof v === "string" && (PRODUCT_IDS as string[]).includes(v);
}

/** The Founder lifetime deal: at most this many, web only. */
export const LIFETIME_CAP = 250;

export type LifetimeState = "open" | "sold_out" | "closed";
/**
 * Whether the Founder deal can be bought. `open` is the LIFETIME_OPEN flag
 * (false once the App Store app launches); `sold` counts completed purchases.
 */
export function lifetimeStatus(sold: number, open: boolean, cap = LIFETIME_CAP): { state: LifetimeState; left: number; sold: number; cap: number } {
  const left = Math.max(0, cap - sold);
  return { state: !open ? "closed" : left <= 0 ? "sold_out" : "open", left, sold, cap };
}

// ---------------------------------------------------------------- entitlements

/** What a user has beyond the stored tier. */
export interface Entitlements {
  /** Operator allowlist (ADMIN_EMAILS). */
  admin?: boolean;
  /** Holds a completed Founder Pro lifetime purchase. */
  lifetimePro?: boolean;
}

/**
 * The tier a request runs with. A lifetime purchase reads as Pro forever:
 * it ignores the stored tier, so a cancelled subscription (which stores "free")
 * can't take Pro away. Everyone else keeps their stored (normalised) tier.
 */
export function effectiveTier(storedTier: string | null | undefined, ent: Entitlements = {}): TierType {
  if (ent.admin || ent.lifetimePro) return "pro";
  return normalizeTier(storedTier);
}

/** A paid tier with an expiry date in the past reads as expired; lifetime never expires. */
export function tierExpired(expiresAt: Date | string | null | undefined, ent: Entitlements = {}, now = Date.now()): boolean {
  if (ent.admin || ent.lifetimePro || !expiresAt) return false;
  return new Date(expiresAt).getTime() < now;
}

/**
 * May this user download a pack? Owners of the pack, and Pro (subscription,
 * lifetime or admin), since Pro includes both packs.
 */
export function canDownloadPack(tier: string | null | undefined, owned: readonly string[], product: ProductId): boolean {
  if (ONE_TIME[product]?.kind !== "pack") return false;
  if (owned.includes(product)) return true;
  return getTierLimits(tier ?? "free").resolvePacks;
}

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

// ---------------------------------------------------------------- pay at export

/**
 * Pay at export: everything in the editor is free to use; a plan is needed
 * only when a file is made beyond the free tier. Each check returns null when
 * the plan covers it, or what's needed and why (shown on the export sheet).
 */
export interface ExportGate { need: Exclude<TierType, "free">; title: string; reason: string; free?: string }

const gate = (need: ExportGate["need"], title: string, reason: string, free?: string): ExportGate => ({ need, title, reason, free });

/** A finished photo. longEdge: output pixels (after crop and size choice); deep: 16-bit PNG or TIFF. */
export function photoGate(tier: string | null | undefined, o: { longEdge: number; deep?: boolean }): ExportGate | null {
  const t = TIER_CONFIG[normalizeTier(tier)];
  if (t.maxExportLongEdge && o.longEdge > t.maxExportLongEdge + 1) {
    return gate("plus", "Export it at full resolution", `Free exports are up to ${t.maxExportLongEdge} px on the long edge. This one is ${Math.round(o.longEdge)} px.`, `Export at ${t.maxExportLongEdge} px free`);
  }
  if (o.deep && !t.deepExport) return gate("plus", "Export 16-bit", "16-bit PNG and TIFF keep the most grading room. They come with Plus.", "Export 8-bit free");
  return null;
}

/** A LUT. used: LUTs already made this month on this device (free tier only). */
export function lutGate(tier: string | null | undefined, o: { grid: number; format: "cube" | "3dl"; log?: boolean; used: number }): ExportGate | null {
  const t = TIER_CONFIG[normalizeTier(tier)];
  if (o.log && !t.logExports) return gate("pro", "Export a log LUT", "LUTs for camera log footage (Apple Log, S-Log3, D-Log M, DaVinci Wide Gamut) come with Pro.");
  if (!t.gridSizes.includes(o.grid as 17 | 33 | 65)) return gate("pro", `Export a ${o.grid}³ LUT`, `${o.grid}-point LUTs come with Pro.`, "Export 33³ free");
  if (!t.formats.includes(o.format)) return gate("plus", `Export a .${o.format}`, `.${o.format} files come with Plus.`, "Export .cube free");
  if (t.monthlyLuts >= 0 && o.used >= t.monthlyLuts) return gate("plus", "Unlimited LUTs", `Free includes ${t.monthlyLuts} LUTs a month, and you've made ${o.used}. Plus makes as many as you like.`);
  return null;
}

/** A finished video. seconds: clip length; longEdge: output pixels. */
export function videoGate(tier: string | null | undefined, o: { seconds: number; longEdge: number }): ExportGate | null {
  const t = TIER_CONFIG[normalizeTier(tier)];
  if (t.videoMaxSeconds >= 0 && o.seconds > t.videoMaxSeconds + 0.5) {
    const need = TIER_CONFIG.plus.videoMaxSeconds < 0 || o.seconds <= TIER_CONFIG.plus.videoMaxSeconds + 0.5 ? "plus" : "pro";
    return gate(need, "Export the whole clip", `${t.displayName} exports video up to ${t.videoMaxSeconds} s. This clip is ${Math.round(o.seconds)} s.`);
  }
  if (!t.video4k && o.longEdge > 1920 + 1) return gate("plus", "Export in 4K", "Free video exports are 1080p. 4K comes with Plus.", "Export 1080p free");
  return null;
}

/** Exporting many photos at once from Library. */
export function batchGate(tier: string | null | undefined): ExportGate | null {
  return TIER_CONFIG[normalizeTier(tier)].batchProcessing ? null : gate("pro", "Export them all at once", "Batch export comes with Pro. You can still open each photo and export it from Develop.");
}

// ---------------------------------------------------------------- App Store (in-app purchase)

/**
 * App Store product IDs for the iPhone app (one subscription group, "Kinora").
 * Set the same prices in App Store Connect; the yearly ones carry the free trial
 * as an introductory offer there.
 */
export const APPLE_PRODUCTS: Record<string, { tier: Exclude<TierType, "free">; interval: BillingInterval }> = {
  "app.kinora.plus.monthly": { tier: "plus", interval: "month" },
  "app.kinora.plus.yearly": { tier: "plus", interval: "year" },
  "app.kinora.pro.monthly": { tier: "pro", interval: "month" },
  "app.kinora.pro.yearly": { tier: "pro", interval: "year" },
};
export const appleProductFor = (tier: Exclude<TierType, "free">, interval: BillingInterval): string =>
  Object.entries(APPLE_PRODUCTS).find(([, v]) => v.tier === tier && v.interval === interval)![0];
