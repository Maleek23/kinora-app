import { useEffect, useMemo, useState } from "react";
import { Link, useLocation } from "wouter";
import { Check } from "lucide-react";
import { KSheet } from "@/components/shell/KSheet";
import { useAuth } from "@/hooks/use-auth";
import { TIER_CONFIG, formatUsd, type ExportGate } from "@shared/tiers";
import { hideWebPurchases } from "@/lib/native/platform";
import { DEFAULT_PARAMS, type CustomLut, type LabParams } from "@/lib/lab/pipeline";
import { useLookThumbs, type SourcePixels } from "@/pages/lab/develop/thumbs";
import { track } from "@/lib/analytics";
import { buy, isAppStore, productFor, storeProducts, type StoreProduct } from "@/lib/native/store";

/**
 * Pay at export: the moment a file needs a plan. Everything in the editor was
 * free, so this sheet shows the user's own edit, says plainly what the plan
 * adds, and always offers the free way out when there is one. In the iPhone
 * app there's no purchase link (App Store rules): members just sign in.
 */
type Billing = { checkoutEnabled: boolean; annualTrialDays?: number; trialEligible?: boolean };
let billingCache: Promise<Billing | null> | null = null;
/** The yearly trial on offer (days), or 0: none set up, checkout off, or this account already had one. */
function useTrialDays(): number {
  const [b, setB] = useState<Billing | null>(null);
  useEffect(() => {
    billingCache ??= fetch("/api/billing/plans", { credentials: "include" }).then(r => (r.ok ? r.json() : null)).catch(() => null);
    let alive = true;
    billingCache.then(v => alive && setB(v));
    return () => { alive = false; };
  }, []);
  return b?.checkoutEnabled && b.trialEligible !== false ? b.annualTrialDays ?? 0 : 0;
}

export function ExportPaywall({ gate, onClose, onFree, preview }: {
  gate: ExportGate | null;
  onClose: () => void;
  /** Export within the free tier instead (shown when gate.free is set). */
  onFree?: () => void;
  /** The edit, shown as the hero of the sheet. */
  preview?: { src: SourcePixels | null; params: LabParams; custom: CustomLut | null };
}) {
  const { user } = useAuth();
  const [loc, navigate] = useLocation();
  const native = hideWebPurchases();
  const appStore = isAppStore();
  const trial = useTrialDays();
  const [iap, setIap] = useState<StoreProduct | null>(null);
  const [iapMsg, setIapMsg] = useState<string | null>(null);
  const [iapBusy, setIapBusy] = useState(false);
  useEffect(() => { if (appStore && gate) storeProducts().then(p => setIap(p[productFor(gate.need, "year")] ?? null)).catch(() => setIap(null)); }, [appStore, gate?.need]); // eslint-disable-line react-hooks/exhaustive-deps
  const plan = gate ? TIER_CONFIG[gate.need] : null;
  const jobs = useMemo(() => (preview && gate ? [{ key: "edit", params: { ...DEFAULT_PARAMS, ...preview.params, grain: 0, halation: 0 }, custom: preview.custom }] : []), [preview, gate]);
  const thumbs = useLookThumbs(gate ? preview?.src ?? null : null, jobs);
  useEffect(() => { if (gate) track("export_prompt_view"); }, [gate?.title]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!gate || !plan) return null;

  const from = gate.need === "pro" ? "exportpro" : "export";
  const go = () => { track("export_prompt_click"); navigate(`/upgrade?plan=${gate.need}&billing=year&from=${from}${trial ? "&trial=1" : ""}`); };
  const trialEnds = new Date(Date.now() + trial * 86400000).toLocaleDateString(undefined, { day: "numeric", month: "long" });
  const here = typeof window !== "undefined" ? window.location.pathname + window.location.search : loc;
  const perMonthYearly = plan.priceYearly / 12;

  return (
    <KSheet open onOpenChange={v => !v && onClose()} eyebrow={`${plan.displayName} · pay at export`} title={gate.title} description={gate.reason} testId="export-paywall">
      <div className="xp">
        {thumbs.edit && (
          <figure className="xp-edit">
            <img src={thumbs.edit} alt="Your edit" />
            <figcaption className="dk-code">YOUR EDIT · SAVED</figcaption>
          </figure>
        )}
        <div className="xp-plan dk-glass">
          <div className="xp-ph">
            <b className="dk-serif">{plan.displayName}</b>
            {!native && <span><b>{formatUsd(plan.priceYearly)}</b>/yr · {formatUsd(Math.round(perMonthYearly * 100) / 100)}/mo billed yearly · or {formatUsd(plan.priceMonthly)}/mo</span>}
          </div>
          <ul>
            {plan.features.slice(0, 4).map(f => <li key={f}><Check aria-hidden="true" />{f}</li>)}
          </ul>
        </div>

        {appStore ? (
          <>
            {user ? (
              <button type="button" className="dk-btn-amber xp-go" disabled={iapBusy || !iap} data-testid="export-paywall-iap"
                onClick={async () => {
                  track("export_prompt_click"); setIapBusy(true); setIapMsg(null);
                  const r = await buy(gate.need, "year");
                  setIapBusy(false);
                  if (r.status === "done") { setIapMsg(`You're on ${plan.displayName}. Tap Export again.`); onClose(); }
                  else if (r.status === "pending") setIapMsg("Waiting for approval. Your plan starts once it's approved.");
                  else if (r.status === "error") setIapMsg(r.error);
                }}>
                {iapBusy ? "Opening the App Store…" : iap?.trial && iap.trialEligible ? `Try ${plan.displayName} free for 1 ${iap.trial}` : `Get ${plan.displayName} · ${iap?.displayPrice ?? ""}/yr`}
              </button>
            ) : (
              <Link href={`/auth?next=${encodeURIComponent(here)}`} className="dk-btn-amber xp-go" data-testid="export-paywall-login">Log in to get {plan.displayName}</Link>
            )}
            {iap && <p className="dk-fine xp-fine">{iap.trial && iap.trialEligible ? `Free for 1 ${iap.trial}, then ${iap.displayPrice} a year. ` : ""}Renews automatically; cancel any time in Settings › Apple ID › Subscriptions. <Link href="/upgrade" className="underline">All plans and terms</Link></p>}
            {iapMsg && <p className="dk-fine xp-fine" role="status">{iapMsg}</p>}
          </>
        ) : native ? (
          !user && <Link href={`/auth?next=${encodeURIComponent(here)}`} className="dk-btn-amber xp-go" data-testid="export-paywall-login">Log in to your {plan.displayName} account</Link>
        ) : (
          <>
            <button type="button" className="dk-btn-amber xp-go" onClick={go} data-testid="export-paywall-upgrade">
              {trial ? `Try ${plan.displayName} free for ${trial} days` : `Get ${plan.displayName}`}
            </button>
            {trial > 0 && (
              <p className="dk-fine xp-fine" data-testid="export-paywall-trial">
                Free until {trialEnds}, then {formatUsd(plan.priceYearly)} a year. Cancel before then and you pay nothing. We email you 3 days before it ends.
              </p>
            )}
          </>
        )}
        {gate.free && onFree && (
          <button type="button" className="dk-btn-ghost xp-go" onClick={onFree} data-testid="export-paywall-free">{gate.free}</button>
        )}
        {!native && !appStore && !user && (
          <p className="dk-fine xp-fine">Already a member? <Link href={`/auth?next=${encodeURIComponent(here)}`} className="underline">Log in</Link></p>
        )}
        <p className="dk-fine xp-fine">
          {appStore ? "Your edit stays here, ready to export." : native ? `${plan.displayName} is managed on your Kinora account. Your edit stays here, ready to export.` : "Your edit stays saved on this device. Cancel any time; exports are yours to use commercially."}
        </p>
      </div>
    </KSheet>
  );
}
