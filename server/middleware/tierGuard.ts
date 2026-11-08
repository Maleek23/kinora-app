import { Request, Response, NextFunction } from "express";
import { User } from "@shared/schema";
import { tierAtLeast, normalizeTier, tierExpired, type TierType } from "@shared/tiers";

export type Tier = TierType;

/** True when the user's plan is the required plan or higher. Legacy names are mapped first. */
export function hasTier(userTier: string, requiredTier: Tier): boolean {
  return tierAtLeast(userTier, requiredTier);
}

export function requireTier(minTier: Tier) {
  return (req: Request, res: Response, next: NextFunction) => {
    if (!req.isAuthenticated()) {
      return res.status(401).json({ 
        error: "Authentication required",
        upgradeRequired: false
      });
    }

    const user = req.user as User & { lifetimePro?: boolean };

    // A dated paid tier can expire; a Founder lifetime purchase never does
    // (req.user already reads as Pro for it, see core/entitlements.ts).
    if (tierExpired(user.tierExpiresAt, { lifetimePro: user.lifetimePro })) {
      return res.status(403).json({
        error: "Your subscription has expired",
        upgradeRequired: true,
        requiredTier: minTier,
        currentTier: "free"
      });
    }

    if (!hasTier(user.tier, minTier)) {
      return res.status(403).json({
        error: `This feature requires ${minTier} tier or higher`,
        upgradeRequired: true,
        requiredTier: minTier,
        currentTier: normalizeTier(user.tier)
      });
    }

    next();
  };
}

export function requireAuth(req: Request, res: Response, next: NextFunction) {
  if (!req.isAuthenticated()) {
    return res.status(401).json({ error: "Authentication required" });
  }
  next();
}
