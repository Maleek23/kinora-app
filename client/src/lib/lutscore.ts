/**
 * The Check LUT grade. Pure, so it can be tested without the page.
 *
 * Banding caps the score at 79: a LUT that bands is "Good" at best, never
 * "Excellent", even when nothing else is wrong.
 */
export interface LutQuality {
  hasInvalidPoints: boolean;
  outOfRangeCount: number;
  bandingDetected: boolean;
}

export type LutScoreVariant = "default" | "secondary" | "destructive";

export interface LutScore {
  score: number;
  label: "Excellent" | "Good" | "Issues Detected";
  variant: LutScoreVariant;
}

export function scoreLut(quality: LutQuality): LutScore {
  let score = 100;
  if (quality.hasInvalidPoints) score -= 30;
  if (quality.outOfRangeCount > 0) score -= Math.min(50, quality.outOfRangeCount / 10);
  if (quality.bandingDetected) score = Math.min(score - 20, 79);
  score = Math.max(0, Math.round(score));

  if (score >= 80) return { score, label: "Excellent", variant: "default" };
  if (score >= 60) return { score, label: "Good", variant: "secondary" };
  return { score, label: "Issues Detected", variant: "destructive" };
}
