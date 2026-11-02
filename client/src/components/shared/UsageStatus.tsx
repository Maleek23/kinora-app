import { Link } from "wouter";
import type { User } from "@shared/schema";

interface UsageStatusProps {
  user: User;
}

/**
 * A readout, not an alert. One line of mono, a hairline meter, and a plain
 * link — this sits in the instrument, so it should not shout.
 */
export function UsageStatus({ user }: UsageStatusProps) {
  const isFree = user.tier === "free";
  const conversionsUsed = user.conversionsThisMonth || 0;
  const conversionsLimit = 3;
  const conversionsRemaining = Math.max(0, conversionsLimit - conversionsUsed);
  const usagePercentage = Math.min(100, (conversionsUsed / conversionsLimit) * 100);
  const atMonthlyLimit = isFree && conversionsUsed >= conversionsLimit;

  if (!isFree) {
    const plan = user.tier === "creator" ? "Creator" : user.tier === "pro" ? "Pro" : "Studio";
    return (
      <div className="studio-usage" data-testid="alert-usage-unlimited">
        <span>Unlimited generations</span>
        <span className="studio-usage-plan">{plan} plan</span>
      </div>
    );
  }

  return (
    <div className="studio-usage" data-testid="alert-usage-counter">
      <span data-testid="text-usage-count">
        {atMonthlyLimit
          ? "Free generations used"
          : `${conversionsRemaining} of ${conversionsLimit} remaining`}
      </span>
      <span className="studio-usage-bar" aria-hidden="true">
        <i style={{ width: `${usagePercentage}%` }} />
      </span>
      <Link href="/upgrade" data-testid="button-upgrade-usage">
        {atMonthlyLimit ? "Upgrade to continue" : "Upgrade"}
      </Link>
    </div>
  );
}
