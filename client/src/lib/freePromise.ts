/**
 * What the free plan includes, said plainly where people decide: on Export and on Plans.
 * The LUT number comes from the plan itself, so the words can't drift from what's enforced.
 *
 * A promise, so keep it true: anything listed here stays free (no moving it behind a plan later).
 */
import { TIER_CONFIG } from "@shared/tiers";

/** LUTs the free plan makes each month (the enforced limit). */
export const FREE_MONTHLY_LUTS = TIER_CONFIG.free.monthlyLuts;

export const FREE_PROMISE = {
  title: "Free means free",
  body: `Every look and tool in Develop, full-resolution photos and videos, no watermark, and that won't change. Free also makes ${FREE_MONTHLY_LUTS} LUTs a month for your editor.`,
  paid: "Plus and Pro add unlimited LUTs, more LUT formats and Look Lab. You never pay to get your own photos out.",
};

/** The Plans page's opening line when it wasn't opened from a specific feature. */
export const PLANS_LEDE = "Edit and save photos and videos with every look for free. Plus and Pro add LUTs for your editor and more tools.";
