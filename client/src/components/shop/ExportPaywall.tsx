import { useEffect, useMemo } from "react";
import { Link, useLocation } from "wouter";
import { Check } from "lucide-react";
import { KSheet } from "@/components/shell/KSheet";
import { useAuth } from "@/hooks/use-auth";
import { TIER_CONFIG, formatUsd, type ExportGate } from "@shared/tiers";
import { hideWebPurchases } from "@/lib/native/platform";
import { DEFAULT_PARAMS, type CustomLut, type LabParams } from "@/lib/lab/pipeline";
import { useLookThumbs, type SourcePixels } from "@/pages/lab/develop/thumbs";
import { track } from "@/lib/analytics";

/**
 * Pay at export: the moment a file needs a plan. Everything in the editor was
 * free, so this sheet shows the user's own edit, says plainly what the plan
 * adds, and always offers the free way out when there is one. In the iPhone
 * app there's no purchase link (App Store rules): members just sign in.
 */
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
  const plan = gate ? TIER_CONFIG[gate.need] : null;
  const jobs = useMemo(() => (preview && gate ? [{ key: "edit", params: { ...DEFAULT_PARAMS, ...preview.params, grain: 0, halation: 0 }, custom: preview.custom }] : []), [preview, gate]);
  const thumbs = useLookThumbs(gate ? preview?.src ?? null : null, jobs);
  useEffect(() => { if (gate) track("export_prompt_view"); }, [gate?.title]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!gate || !plan) return null;

  const from = gate.need === "pro" ? "exportpro" : "export";
  const go = () => { track("export_prompt_click"); navigate(`/upgrade?plan=${gate.need}&billing=year&from=${from}`); };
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

        {native ? (
          !user && <Link href={`/auth?next=${encodeURIComponent(here)}`} className="dk-btn-amber xp-go" data-testid="export-paywall-login">Log in to your {plan.displayName} account</Link>
        ) : (
          <button type="button" className="dk-btn-amber xp-go" onClick={go} data-testid="export-paywall-upgrade">Get {plan.displayName}</button>
        )}
        {gate.free && onFree && (
          <button type="button" className="dk-btn-ghost xp-go" onClick={onFree} data-testid="export-paywall-free">{gate.free}</button>
        )}
        {!native && !user && (
          <p className="dk-fine xp-fine">Already a member? <Link href={`/auth?next=${encodeURIComponent(here)}`} className="underline">Log in</Link></p>
        )}
        <p className="dk-fine xp-fine">
          {native ? `${plan.displayName} is managed on your Kinora account. Your edit stays here, ready to export.` : "Your edit stays saved on this device. Cancel any time; exports are yours to use commercially."}
        </p>
      </div>
    </KSheet>
  );
}
