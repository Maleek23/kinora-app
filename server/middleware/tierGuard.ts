import { Request, Response, NextFunction } from "express";
import { User } from "@shared/schema";
import { tierAtLeast, normalizeTier, type TierType } from "@shared/tiers";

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

    const user = req.user as User;
    
    // Check if tier has expired
    if (user.tierExpiresAt && new Date(user.tierExpiresAt) < new Date()) {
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
