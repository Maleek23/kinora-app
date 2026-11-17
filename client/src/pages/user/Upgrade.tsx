import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { Check, Loader2, Minus, RotateCw, X } from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { queryClient } from "@/lib/queryClient";
import { track } from "@/lib/analytics";
import { useVariant } from "@/lib/experiments";
import { readFirstRun } from "@/lib/firstrun";
import { hideWebPurchases } from "@/lib/native/platform";
import { isAppStore } from "@/lib/native/store";
import { AppStorePlans } from "./AppStorePlans";
import { PackCards } from "@/components/shop/PackCards";
import { ManageBilling } from "@/components/shared/ManageBilling";
import {
  TIER_CONFIG,
  annualSavingPercent,
  billingPlanFor,
  formatUsd as money,
  normalizeTier,
  type BillingInterval,
  type TierLimits,
  type TierType,
} from "@shared/tiers";
import { haptic } from "@/lib/motion";
import { useDarkStatusBar } from "@/lib/native/statusbar";

/**
 * Plans (/upgrade), an L4 full-screen page (docs/design/prototype: Paywall).
 * Public: signed-out visitors see prices and log in when they choose a paid
 * plan. Every price and every row of the comparison comes from shared/tiers.ts,
 * the same table the server enforces; checkout charges the Stripe Price ID on
 * the server. In the iPhone app nothing is sold here (App Store 3.1.1): it
 * shows what each plan includes and restores what the account already has.
 */

const ORDER: TierType[] = ["free", "plus", "pro"];
const BACKDROP = "/media/landing/src-lamp-1280.webp";

type Cell = string | boolean;
const lim = (n: number, unit = "") => (n < 0 ? "∞" : `${n}${unit}`);
const secs = (s: number) => (s < 0 ? "No limit" : s >= 60 ? `${Math.round(s / 60)} min` : `${s} s`);
const ROWS: [string, (t: TierLimits) => Cell][] = [
  ["Every look and tool in Develop", () => true],
  ["Photo export", (t) => (t.maxExportLongEdge ? `${Math.round(t.maxExportLongEdge / 1024)}K` : "Full")],
  ["16-bit TIFF and tiled", (t) => t.deepExport],
  ["LUTs a month", (t) => lim(t.monthlyLuts)],
  ["Look Lab looks a month", (t) => lim(t.lookLabPerMonth)],
  ["Video export length", (t) => secs(t.videoMaxSeconds)],
  ["4K video", (t) => t.video4k],
  ["LUT formats", (t) => (t.formats.length === 1 ? ".cube" : t.formats.length < 6 ? t.formats.map((f) => "." + f).join(" ") : "All 6")],
  ["65-point LUTs", (t) => t.gridSizes.includes(65)],
  ["Log and DaVinci Wide Gamut", (t) => t.logExports],
  ["Both LUT packs included", (t) => t.resolvePacks],
  ["Check and Repair, batch", (t) => t.hasAnalyzer && t.batchProcessing],
  ["Saved LUTs", (t) => lim(t.maxPresets)],
];

const WHY: Record<string, string> = {
  export: "Your edit is ready. Plus exports it at full resolution, with unlimited LUTs; Pro adds 65-point and log LUTs.",
  exportpro: "65-point LUTs, log exports and batch export are part of Pro.",
  luttools: "65-point LUTs and the Check and Repair tools are part of Pro.",
  packs: "Pro includes both LUT packs.",
  looklab: "Plus makes as many Look Lab looks as you like.",
  look: "Plus opens every look at full size.",
};
const PRO_FIRST = new Set(["exportpro", "luttools", "packs"]);

interface BillingInfo { checkoutEnabled: boolean; annualTrialDays?: number; trialEligible?: boolean }

export default function Upgrade() {
  useDarkStatusBar();
  const { user, isLoading: authLoading } = useAuth();
  const [, navigate] = useLocation();
  const native = hideWebPurchases();
  const params = typeof window !== "undefined" ? new URLSearchParams(window.location.search) : new URLSearchParams();
  const from = params.get("from") ?? "";
  const canceled = params.has("canceled");

  // Billing period: ?billing= wins, then the A/B default (yearly unless the experiment says monthly).
  const billingFirst = useVariant("plans_billing_default");
  const asked = params.get("billing");
  const [interval, setBilling] = useState<BillingInterval>(asked === "year" || asked === "month" ? asked : billingFirst === "monthly_first" ? "month" : "year");

  const currentTier: TierType | null = user ? normalizeTier(user.tier) : null;
  const [sel, setSel] = useState<TierType>(() => {
    const p = params.get("plan");
    if (p === "plus" || p === "pro") return p;
    if (PRO_FIRST.has(from)) return "pro";
    const fr = readFirstRun().plan;
    return fr === "pro" ? "pro" : "plus";
  });
  // Someone already on Plus opens Plans to look at Pro.
  useEffect(() => { if (currentTier === "plus" && sel === "plus" && !params.get("plan")) setSel("pro"); }, [currentTier]); // eslint-disable-line react-hooks/exhaustive-deps

  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [restoring, setRestoring] = useState(false);

  const { data: billing } = useQuery<BillingInfo | null>({
    queryKey: ["/api/billing/plans"],
    queryFn: async () => { try { const r = await fetch("/api/billing/plans"); return r.ok ? await r.json() : null; } catch { return null; } },
    staleTime: 300_000,
    enabled: !native,
  });
  const trialDays = interval === "year" && billing?.trialEligible !== false ? billing?.annualTrialDays ?? 0 : 0;

  useEffect(() => { track("plans_view"); document.body.dataset.focusTool = "1"; return () => { delete document.body.dataset.focusTool; }; }, []);
  const prevTitle = useRef(typeof document !== "undefined" ? document.title : "");
  useEffect(() => { const t = prevTitle.current; document.title = "Plans · Kinora"; return () => { document.title = t || "Kinora"; }; }, []);

  const close = () => (history.length > 1 ? history.back() : navigate(user ? "/me" : "/"));

  const restore = async () => {
    if (restoring) return;
    if (!user) { navigate("/auth?next=/upgrade"); return; }
    setRestoring(true); setNote(null);
    await Promise.all([
      queryClient.refetchQueries({ queryKey: ["/api/user"] }),
      queryClient.refetchQueries({ queryKey: ["/api/shop"] }),
    ]).catch(() => undefined);
    const u = queryClient.getQueryData<{ tier?: string } | null>(["/api/user"]);
    const shop = queryClient.getQueryData<{ owned?: string[] } | null>(["/api/shop"]);
    const t = normalizeTier(u?.tier ?? user.tier);
    const owned = shop?.owned?.length ?? 0;
    setNote(t === "free" && !owned
      ? "Nothing to restore on this account. If you paid with another email, log in with that one."
      : `Up to date: ${TIER_CONFIG[t].displayName}${owned ? ` and ${owned} pack${owned > 1 ? "s" : ""}` : ""} on this account.`);
    setRestoring(false);
    haptic(8);
  };

  const choose = async () => {
    setError(null);
    if (sel === "free") { if (!user) navigate("/auth?next=/"); else close(); return; }
    if (!user) { navigate(`/auth?next=${encodeURIComponent(`/upgrade?plan=${sel}&billing=${interval}`)}`); return; }
    const plan = billingPlanFor(sel, interval);
    if (!plan) return;
    track("checkout_start");
    setPending(true);
    haptic(10);
    try {
      const res = await fetch("/api/create-checkout-session", {
        method: "POST", headers: { "Content-Type": "application/json" }, credentials: "include",
        body: JSON.stringify({ plan: plan.id }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.url) { window.location.href = data.url; return; }
      setError(data.error || "Checkout couldn't start. No payment was taken. Please try again.");
    } catch {
      setError("We couldn't reach the server. Check your connection and try again. No payment was taken.");
    }
    setPending(false);
  };

  // Errors and restore notes show at the top; bring them into view from the dock.
  useEffect(() => {
    if (!error && !note) return;
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    document.querySelector(".pw-note")?.scrollIntoView({ block: "center", behavior: reduce ? "auto" : "smooth" });
  }, [error, note]);

  const t = TIER_CONFIG[sel];
  const yearly = interval === "year";
  const price = yearly ? t.priceYearly : t.priceMonthly;
  const isCurrent = currentTier === sel;
  const free = TIER_CONFIG.free;
  const terms = useMemo(() => {
    if (sel === "free") return `Free stays free: every look and tool to edit with, photos up to ${Math.round(free.maxExportLongEdge / 1024)}K, ${free.monthlyLuts} LUTs a month. No card needed.`;
    const cost = yearly ? `${money(price)} a year` : `${money(price)} a month`;
    return trialDays > 0
      ? `${trialDays}-day free trial, then ${cost} for ${t.displayName} until you cancel. Cancel before the trial ends and you won't be charged.`
      : `${cost} for ${t.displayName}, renewing until you cancel. Cancel any time in Manage billing and keep it to the end of the period.`;
  }, [sel, yearly, price, trialDays, t.displayName, free]);

  const cta = sel === "free"
    ? (user ? "Continue with Free" : "Start free")
    : !user ? `Log in to choose ${t.displayName}`
    : trialDays > 0 && currentTier === "free" ? `Start ${trialDays}-day free trial`
    : currentTier && currentTier !== "free" ? `Switch to ${t.displayName}`
    : `Continue with ${t.displayName}`;

  if (authLoading) return <div className="pw dark" aria-busy="true" />;

  const headerRow = (
    <header className="lk-hrow">
      <button type="button" className="dk-ibtn dk-glass" onClick={close} aria-label="Close" data-testid="plans-close"><X aria-hidden /></button>
      <span className="dk-eyebrow-c">Plans</span>
      <button type="button" className="pw-restore" onClick={restore} disabled={restoring} data-testid="plans-restore">
        {restoring ? <Loader2 className="animate-spin" aria-hidden /> : <RotateCw aria-hidden />}Restore
      </button>
    </header>
  );

  const table = (
    <section className="pw-feat dk-glass" aria-label="Compare plans">
      <div className="pw-feat-grid" role="table" aria-label="What each plan includes">
        <div role="row" className="pw-fr pw-fh">
          <span role="columnheader">Compare</span>
          {ORDER.map((id) => <span key={id} role="columnheader" className={sel === id ? "is-sel" : ""}>{TIER_CONFIG[id].displayName}</span>)}
        </div>
        {ROWS.map(([label, get]) => (
          <div role="row" className="pw-fr" key={label}>
            <span role="rowheader">{label}</span>
            {ORDER.map((id) => {
              const v = get(TIER_CONFIG[id]);
              return (
                <span role="cell" key={id} className={sel === id ? "is-sel" : ""}>
                  {v === true ? <Check aria-label="Included" /> : v === false ? <Minus className="pw-no" aria-label="Not included" /> : v}
                </span>
              );
            })}
          </div>
        ))}
      </div>
    </section>
  );

  if (native) {
    return (
      <div className="pw dark" data-testid="plans-page">
        <div className="lk-bd" aria-hidden="true"><img src={BACKDROP} alt="" /></div>
        <div className="pw-scroll">
          {headerRow}
          <div className="pw-head">
            <h1 className="dk-serif pw-h1">Your plan: <em>{TIER_CONFIG[currentTier ?? "free"].displayName}</em></h1>
            {isAppStore()
              ? <p className="pw-lede">{WHY[from] ?? "Edit with every look and tool for free. Pay when you export."}</p>
              : <p className="pw-lede" data-testid="not-in-app">Plans aren't for sale in this version of the app. Anything already on your Kinora account is here when you sign in.</p>}
          </div>
          {note && <p role="status" className="pw-note dk-glass">{note}</p>}
          {isAppStore() && <AppStorePlans signedIn={!!user} currentTier={currentTier}
            initial={{ tier: (params.get("plan") === "pro" ? "pro" : params.get("plan") === "plus" ? "plus" : undefined), interval: params.get("billing") === "month" ? "month" : params.get("billing") === "year" ? "year" : undefined }} />}
          {table}
          <Link href="/downloads" className="lk-btn dk-glass">Your downloads</Link>
        </div>
      </div>
    );
  }

  return (
    <div className="pw dark" data-testid="plans-page">
      <div className="lk-bd" aria-hidden="true"><img src={BACKDROP} alt="" /></div>
      <div className="pw-scroll">
        {headerRow}

        <div className="pw-head">
          <h1 className="dk-serif pw-h1">Kinora <em>Plus</em> &amp; <em>Pro</em></h1>
          <p className="pw-lede">{WHY[from] ?? "Edit with every look and tool for free. Pay when you export."} Exports are yours to use commercially on every plan.</p>
        </div>

        {(error || canceled) && (
          <p role="alert" className="pw-note dk-glass is-warn" data-testid="checkout-error">{error || "Checkout was cancelled. You haven't been charged."}</p>
        )}
        {note && <p role="status" className="pw-note dk-glass">{note}</p>}

        {currentTier && currentTier !== "free" && (
          <div className="pw-current dk-glass" data-testid="plans-current">
            <span><b>You're on {TIER_CONFIG[currentTier].displayName}</b><small>Change plan, card or invoices, or cancel.</small></span>
            <ManageBilling className="pw-ghost" />
          </div>
        )}

        <div className="dk-seg dk-glass pw-bill" role="radiogroup" aria-label="Billing period" style={{ "--n": 2, "--i": interval === "year" ? 1 : 0 } as React.CSSProperties}>
          <span className="dk-seg-i" aria-hidden="true" />
          {(["month", "year"] as BillingInterval[]).map((iv) => (
            <button key={iv} type="button" role="radio" aria-checked={interval === iv} onClick={() => { setBilling(iv); haptic(5); }} data-testid={`billing-interval-${iv}`}>
              {iv === "month" ? "Monthly" : `Yearly · save ${annualSavingPercent("plus")}%`}
            </button>
          ))}
        </div>

        <div className="pw-plans" role="radiogroup" aria-label="Plan">
          {ORDER.map((id) => {
            const p = TIER_CONFIG[id];
            const amt = id === "free" ? 0 : yearly ? p.priceYearly : p.priceMonthly;
            return (
              <button
                key={id} type="button" role="radio" aria-checked={sel === id}
                className={`pw-plan dk-glass${id === "plus" ? " is-hi" : ""}`}
                onClick={() => { if (sel !== id) { setSel(id); haptic(4); } }}
                data-testid={`card-tier-${id}`}
              >
                <span className="pw-plan-h">
                  <span>
                    <b className="dk-serif">{p.displayName}</b>
                    {currentTier === id ? <i className="pw-badge is-cur" data-testid={`badge-current-tier-${id}`}>Your plan</i> : id === "plus" ? <i className="pw-badge">Recommended</i> : null}
                  </span>
                  <span className="pw-amt">
                    <b data-testid={`price-${id}`} key={`${id}-${interval}`}>{money(amt)}</b>
                    <small>{id === "free" ? "forever" : yearly ? "a year" : "a month"}</small>
                  </span>
                </span>
                <span className="pw-tag">{id === "free" ? "Try it all on your own photos" : id === "plus" ? "Every look, full size, as many LUTs as you like" : "For log footage and DaVinci Resolve"}</span>
                {id !== "free" && (
                  <span className="pw-pnote" data-testid={`price-note-${id}`}>
                    {yearly ? `${money(+(p.priceYearly / 12).toFixed(2))} a month, billed yearly · save ${annualSavingPercent(id)}%` : `or ${money(p.priceYearly)} a year`}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {table}

        <p className="pw-terms" data-testid="plans-terms">{terms}</p>
        <p className="dk-fine pw-c">Plus and Pro renew automatically until you cancel. Prices in US dollars, plus tax where it applies. In the iPhone app, Apple handles billing.</p>

        <section className="pw-once" aria-labelledby="plans-one-time">
          <div>
            <p className="dk-eyebrow-c">Pay once</p>
            <h2 id="plans-one-time" className="dk-serif pw-h2">LUT packs and the Founder deal</h2>
            <p className="dk-fine">Ready-made .cube LUTs for your editor, baked with Kinora's own export code and checked against it. Pro includes both packs. Downloads appear in <Link href="/downloads" className="underline">Your downloads</Link>.</p>
          </div>
          <PackCards testIdPrefix="plans" />
        </section>

        <section className="pw-good" aria-labelledby="plans-good">
          <h2 id="plans-good" className="dk-eyebrow-c">Good to know</h2>
          <p className="dk-fine">Cancel any time and keep access to the end of the period. New subscriptions, packs and the Founder deal can be refunded within 14 days.</p>
          <p className="dk-fine">Students and creator-programme members get 40% off yearly plans. Ask through <Link href="/help#discounts" className="underline">Help</Link>.</p>
          <nav className="pw-legal" aria-label="Plans legal">
            <Link href="/terms">Terms</Link><Link href="/privacy">Privacy</Link><Link href="/refunds">Refunds</Link>
            <button type="button" onClick={restore}>Restore purchases</button>
          </nav>
        </section>
      </div>

      <div className="lk-dock dk-glass-hi pw-dock">
        <span className="pw-dock-t" aria-live="polite">
          <b>{t.displayName}</b>
          <small>{sel === "free" ? "Free forever" : `${money(price)} ${yearly ? "a year" : "a month"}`}</small>
        </span>
        {isCurrent && sel !== "free" ? (
          <ManageBilling className="lk-use pw-cta" />
        ) : (
          <button type="button" className="lk-use pw-cta" onClick={choose} disabled={pending || (isCurrent && sel === "free" && !!user)} data-testid={`button-subscribe-${sel}`}>
            {pending ? <Loader2 className="animate-spin" aria-hidden /> : null}
            <span>{isCurrent ? "Your plan" : cta}</span>
          </button>
        )}
      </div>
    </div>
  );
}
