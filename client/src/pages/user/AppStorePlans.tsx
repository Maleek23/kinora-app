import { useEffect, useState } from "react";
import { Link, useLocation } from "wouter";
import { Check } from "lucide-react";
import { TIER_CONFIG, type BillingInterval, type TierType } from "@shared/tiers";
import { buy, manageSubscriptions, productFor, restore, storeProducts, type StoreProduct } from "@/lib/native/store";
import { haptic } from "@/lib/motion";

type Paid = Exclude<TierType, "free">;

/**
 * Plans in the iPhone app, bought with Apple (App Store guideline 3.1.1).
 * Prices come from the App Store in the user's own currency. Shows what Apple
 * requires on a subscription screen: price and period, the trial, how renewal
 * works, Restore Purchases, and links to the Terms and Privacy Policy.
 */
export function AppStorePlans({ signedIn, currentTier, initial }: { signedIn: boolean; currentTier: TierType | null; initial?: { tier?: Paid; interval?: BillingInterval } }) {
  const [, navigate] = useLocation();
  const [products, setProducts] = useState<Record<string, StoreProduct> | null>(null);
  const [loadErr, setLoadErr] = useState<string | null>(null);
  const [tier, setTier] = useState<Paid>(initial?.tier ?? (currentTier === "plus" ? "pro" : "plus"));
  const [interval, setBilling] = useState<BillingInterval>(initial?.interval ?? "year");
  const [busy, setBusy] = useState<null | "buy" | "restore">(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => { storeProducts().then(setProducts).catch(e => setLoadErr((e as Error).message || "The App Store didn't answer.")); }, []);

  const p = products?.[productFor(tier, interval)];
  const plan = TIER_CONFIG[tier];
  const trial = p?.trial && p.trialEligible ? p.trial : null;
  const onPlan = currentTier === tier;

  const subscribe = async () => {
    if (!signedIn) { navigate(`/auth?next=${encodeURIComponent(`/upgrade?plan=${tier}&billing=${interval}`)}`); return; }
    setBusy("buy"); setMsg(null);
    const r = await buy(tier, interval);
    setBusy(null);
    if (r.status === "done") { haptic("success"); setMsg({ ok: true, text: `You're on ${TIER_CONFIG[r.tier as Paid]?.displayName ?? plan.displayName}. Thank you! Every export is open now.` }); }
    else if (r.status === "pending") setMsg({ ok: true, text: "Waiting for approval (for example Ask to Buy). Your plan starts as soon as it's approved." });
    else if (r.status === "error") setMsg({ ok: false, text: r.error });
  };

  const doRestore = async () => {
    if (!signedIn) { navigate(`/auth?next=${encodeURIComponent("/upgrade")}`); return; }
    setBusy("restore"); setMsg(null);
    const r = await restore();
    setBusy(null);
    setMsg(r.restored ? { ok: true, text: "Restored. Your plan is back on this account." } : { ok: false, text: r.error ?? "Nothing to restore on this Apple ID." });
  };

  const seg = (n: number, i: number) => ({ "--n": n, "--i": i } as React.CSSProperties);
  return (
    <div className="pw-iap" data-testid="appstore-plans">
      <div className="dk-seg" role="radiogroup" aria-label="Plan" style={seg(2, tier === "plus" ? 0 : 1)}>
        <span className="dk-seg-i" aria-hidden="true" />
        {(["plus", "pro"] as Paid[]).map(t => <button key={t} type="button" role="radio" aria-checked={tier === t} onClick={() => setTier(t)}>{TIER_CONFIG[t].displayName}</button>)}
      </div>
      <div className="dk-seg" role="radiogroup" aria-label="Billing" style={seg(2, interval === "year" ? 0 : 1)}>
        <span className="dk-seg-i" aria-hidden="true" />
        <button type="button" role="radio" aria-checked={interval === "year"} onClick={() => setBilling("year")}>Yearly</button>
        <button type="button" role="radio" aria-checked={interval === "month"} onClick={() => setBilling("month")}>Monthly</button>
      </div>

      <div className="pw-iap-card dk-glass">
        <b className="dk-serif">{plan.displayName}</b>
        <p className="pw-iap-price" data-testid="iap-price">
          {p ? <><span>{p.displayPrice}</span> / {p.period ?? interval}</> : loadErr ? "Price unavailable" : "Loading price…"}
        </p>
        {trial && <p className="pw-iap-trial">Free for 1 {trial === "week" ? "week" : trial}, then {p!.displayPrice} / {p!.period ?? interval}</p>}
        <ul>{plan.features.slice(0, 5).map(f => <li key={f}><Check aria-hidden="true" />{f}</li>)}</ul>
      </div>

      {onPlan ? (
        <button type="button" className="dk-btn-amber pw-iap-go" onClick={() => manageSubscriptions().catch(() => undefined)} data-testid="iap-manage">Manage subscription</button>
      ) : (
        <button type="button" className="dk-btn-amber pw-iap-go" onClick={subscribe} disabled={!!busy || !p} data-testid="iap-subscribe">
          {busy === "buy" ? "Opening the App Store…" : !signedIn ? "Log in to subscribe" : trial ? "Start free trial" : `Subscribe for ${p?.displayPrice ?? ""}`}
        </button>
      )}
      <button type="button" className="dk-btn-ghost pw-iap-go" onClick={doRestore} disabled={!!busy} data-testid="iap-restore">{busy === "restore" ? "Restoring…" : "Restore purchases"}</button>
      {msg && <p role="status" className={`pw-note dk-glass${msg.ok ? "" : " is-warn"}`}>{msg.text}</p>}
      {loadErr && <p className="pw-note dk-glass is-warn">The App Store didn't answer ({loadErr}). Check your connection and open this page again.</p>}

      <p className="dk-fine pw-iap-legal" data-testid="iap-terms">
        {trial ? `After the free ${trial}, ` : ""}Payment is charged to your Apple ID{trial ? "" : " when you confirm"}. The subscription renews automatically at the same price each {p?.period ?? interval} unless you cancel at least 24 hours before the end of the current period. Manage or cancel any time in Settings › Apple ID › Subscriptions.
        {" "}<Link href="/terms" className="underline">Terms of Use</Link> · <Link href="/privacy" className="underline">Privacy Policy</Link>
      </p>
      <p className="dk-fine pw-iap-legal">Your plan is linked to your Kinora account{signedIn ? "" : " (log in first)"}, so it also works on the web.</p>
    </div>
  );
}
