import {
  TierType,
  TIER_CONFIG,
  TIER_RANK,
  normalizeTier,
  getTierLimits,
  canUseGridSize,
  canUseFormat,
  getTierDisplayName as sharedDisplayName,
} from "@shared/tiers";

// Re-export for convenience. Plans and entitlements live in shared/tiers.ts.
export { TIER_CONFIG, type TierType };

/** The signed-in user's plan; signed out reads as Free. Legacy names are mapped. */
export function getUserTier(user: { tier?: string | null } | null | undefined): TierType {
  return normalizeTier(user?.tier);
}

/** True when `userTier` is `requiredTier` or higher. */
export function canAccess(userTier: TierType, requiredTier: TierType): boolean {
  return TIER_RANK[normalizeTier(userTier)] >= TIER_RANK[requiredTier];
}

export function isGridSizeAllowed(tier: TierType, gridSize: number): boolean {
  return canUseGridSize(tier, gridSize);
}

export function isFormatAllowed(tier: TierType, format: string): boolean {
  return canUseFormat(tier, format);
}

export function getTierDisplayName(tier: TierType): string {
  return sharedDisplayName(tier);
}

export function getTierFeatures(tier: TierType): string[] {
  return getTierLimits(tier).features;
}
