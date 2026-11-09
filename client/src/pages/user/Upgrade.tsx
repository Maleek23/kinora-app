import { useEffect, useState } from "react";
import { Link, useLocation } from "wouter";
import { Check, Loader2 } from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { useToast } from "@/hooks/use-toast";
import { track } from "@/lib/analytics";
import { useVariant } from "@/lib/experiments";
import { PackCards } from "@/components/shop/PackCards";
import {
  TIER_CONFIG,
  annualSavingPercent,
  billingPlanFor,
  normalizeTier,
  type BillingInterval,
  type TierType,
} from "@shared/tiers";

const ORDER: TierType[] = ["free", "plus", "pro"];

function money(v: number): string {
  return Number.isInteger(v) ? `$${v}` : `$${v.toFixed(2)}`;
}

/**
 * Plans. Public: signed-out visitors see prices and are sent to log in when
 * they choose a paid plan. Prices shown here are display copy from
 * shared/tiers.ts; checkout charges the Stripe Price ID configured on the
 * server, and refuses with a clear message when one is missing.
 */
export default function Upgrade() {
  const { user, isLoading: authLoading } = useAuth();
  const { toast } = useToast();
  const [, navigate] = useLocation();
  // A/B experiment: which billing period is preselected (default: yearly, as before).
  const billingFirst = useVariant("plans_billing_default");
  // ?billing=year|month (from the post-export Plans sheet) wins over the experiment's default.
  const asked = typeof window !== "undefined" ? new URLSearchParams(window.location.search).get("billing") : null;
  const [interval, setBilling] = useState<BillingInterval>(asked === "year" || asked === "month" ? asked : billingFirst === "monthly_first" ? "month" : "year");
  const [pending, setPending] = useState<TierType | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => { track("plans_view"); }, []);

  if (authLoading) {
    return (
      <div className="flex min-h-[50vh] items-center justify-center">
        <Loader2 className="h-6 w-6 animate-spin text-border" />
      </div>
    );
  }

  const currentTier: TierType | null = user ? normalizeTier(user.tier) : null;
  const canceled = typeof window !== "undefined" && new URLSearchParams(window.location.search).has("canceled");

  const choose = async (tier: TierType) => {
    setError(null);
    if (!user) {
      navigate(tier === "free" ? "/auth?next=/" : "/auth?next=/upgrade");
      return;
    }
    const plan = billingPlanFor(tier, interval);
    if (!plan) return;
    track("checkout_start");
    setPending(tier);
    try {
      const res = await fetch("/api/create-checkout-session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ plan: plan.id }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.url) {
        window.location.href = data.url;
        return;
      }
      const message = data.error || "Checkout couldn't start. No payment was taken. Please try again.";
      setError(message);
      toast({ title: "Checkout isn't available", description: message, variant: "destructive" });
    } catch {
      const message = "We couldn't reach the server. Check your connection and try again. No payment was taken.";
      setError(message);
      toast({ title: "Checkout isn't available", description: message, variant: "destructive" });
    }
    setPending(null);
  };

  return (
    <div className="container mx-auto max-w-6xl px-4 py-12">
      <div className="k-page-head justify-items-center text-center">
        <p className="k-eyebrow">Plans</p>
        <h2 className="k-title">Develop free. Pay for depth.</h2>
        <p className="k-lede mx-auto">
          Develop runs free in your browser. Plus unlocks every look at full resolution; Pro adds the Resolve and log
          workflow. Exports are yours to use commercially on every plan.
        </p>
      </div>

      <div className="mb-8 flex justify-center">
        <div role="radiogroup" aria-label="Billing period" className="inline-flex rounded-full border border-border p-1">
          {(["month", "year"] as BillingInterval[]).map((iv) => (
            <button
              key={iv}
              type="button"
              role="radio"
              aria-checked={interval === iv}
              data-testid={`billing-interval-${iv}`}
              onClick={() => setBilling(iv)}
              className={`min-h-[40px] rounded-full px-5 text-sm transition-colors ${interval === iv ? "bg-foreground text-background" : "text-muted-foreground hover:text-foreground"}`}
            >
              {iv === "month" ? "Monthly" : "Yearly · save a third"}
            </button>
          ))}
        </div>
      </div>

      {(error || canceled) && (
        <div
          role="alert"
          data-testid="checkout-error"
          className="mx-auto mb-6 max-w-2xl rounded-[var(--radius-card)] border border-border bg-card px-4 py-3 text-sm"
        >
          {error || "Checkout was cancelled. You haven't been charged."}
        </div>
      )}

      <div className="grid gap-5 md:grid-cols-3">
        {ORDER.map((tier) => {
          const t = TIER_CONFIG[tier];
          const isCurrent = currentTier === tier;
          const yearly = interval === "year";
          const price = tier === "free" ? 0 : yearly ? t.priceYearly : t.priceMonthly;
          const recommended = tier === "plus";
          return (
            <div
              key={tier}
              data-testid={`card-tier-${tier}`}
              className={`flex flex-col gap-4 rounded-[var(--radius-card)] border bg-card p-6 ${recommended ? "border-foreground/60" : "border-border"} ${isCurrent ? "ring-2 ring-[var(--k-safelight)]" : ""}`}
            >
              <div className="flex items-baseline justify-between gap-2">
                <h3 className="k-section-title text-lg">{t.displayName}</h3>
                {isCurrent ? (
                  <span className="k-eyebrow" data-testid={`badge-current-tier-${tier}`}>Your plan</span>
                ) : recommended ? (
                  <span className="k-eyebrow">Most people</span>
                ) : null}
              </div>
              <p className="text-sm text-muted-foreground">{t.tagline}</p>
              <div>
                <span className="text-4xl font-normal tracking-tight tabular-nums" data-testid={`price-${tier}`}>{money(price)}</span>
                <span className="ml-1 text-sm text-muted-foreground">
                  {tier === "free" ? "forever" : yearly ? "/ year" : "/ month"}
                </span>
                {tier !== "free" && (
                  <p className="mt-1 text-xs text-muted-foreground" data-testid={`price-note-${tier}`}>
                    {yearly
                      ? `${money(+(t.priceYearly / 12).toFixed(2))} a month, billed yearly · save ${annualSavingPercent(tier)}%`
                      : `or ${money(t.priceYearly)} a year`}
                  </p>
                )}
              </div>
              <ul className="flex-1 space-y-2 text-sm">
                {t.features.map((f) => (
                  <li key={f} className="flex items-start gap-2">
                    <Check className="mt-0.5 h-4 w-4 shrink-0 text-[var(--k-safelight)]" aria-hidden />
                    <span>{f}</span>
                  </li>
                ))}
              </ul>
              {tier === "free" ? (
                currentTier === null ? (
                  <button type="button" className="k-btn-line w-full" onClick={() => choose("free")} data-testid="button-subscribe-free">Start free</button>
                ) : (
                  <button type="button" className="k-btn-line w-full" disabled>{isCurrent ? "Your plan" : "Included"}</button>
                )
              ) : (
                <button
                  type="button"
                  className={`${recommended ? "k-btn" : "k-btn-line"} w-full`}
                  onClick={() => choose(tier)}
                  disabled={pending !== null || isCurrent}
                  data-testid={`button-subscribe-${tier}`}
                >
                  {pending === tier ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null}
                  {isCurrent ? "Your plan" : currentTier === null ? `Choose ${t.displayName}` : `Switch to ${t.displayName}`}
                </button>
              )}
            </div>
          );
        })}
      </div>

      <section className="mt-14 space-y-4" aria-labelledby="plans-one-time">
        <div className="k-page-head" style={{ marginBottom: 8 }}>
          <p className="k-eyebrow">Pay once</p>
          <h2 id="plans-one-time" className="k-title" style={{ fontSize: "clamp(22px, 2.6vw, 30px)" }}>LUT packs and the Founder deal</h2>
          <p className="k-lede">
            Ready-made .cube LUTs for your editor, baked with Kinora's own export code and checked against it. Pro includes
            both packs. Buy on the web; downloads appear in <Link href="/downloads" className="underline">Your downloads</Link>.
          </p>
        </div>
        <PackCards testIdPrefix="plans" />
      </section>

      <div className="mx-auto mt-10 grid max-w-4xl gap-6">
        <div className="space-y-2 text-sm text-muted-foreground">
          <h3 className="k-section-title text-foreground">Good to know</h3>
          <p>Prices are in US dollars; tax is added where required. Cancel any time and keep access to the end of the period.</p>
          <p>
            New subscriptions, packs and the Founder deal can be refunded within 14 days. See the <Link href="/refunds" className="underline">refund policy</Link> and{" "}
            <Link href="/terms" className="underline">terms</Link>. In the iPhone app, Apple handles billing.
          </p>
          <p>Students and creator-programme members get 40% off yearly plans. Ask through <Link href="/help#discounts" className="underline">Help</Link>.</p>
        </div>
      </div>
    </div>
  );
}
