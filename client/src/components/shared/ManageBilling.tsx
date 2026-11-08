import { useState } from "react";
import { useSupportEmail } from "@/hooks/use-support-email";

/**
 * "Manage billing": opens Stripe's customer portal (change plan, card,
 * invoices, cancel) via /api/billing/portal. When billing isn't set up, or the
 * account has never paid, it says so and offers the support email instead.
 */
export function ManageBilling({ className = "k-btn-line", label = "Manage billing" }: { className?: string; label?: string }) {
  const email = useSupportEmail();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const open = async () => {
    setBusy(true); setMsg(null);
    try {
      const res = await fetch("/api/billing/portal", { method: "POST", credentials: "include" });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.url) { window.location.href = data.url; return; }
      setMsg(res.status === 401 ? "Log in to manage billing." : data.error || "Billing couldn't open just now.");
    } catch {
      setMsg("Billing couldn't open just now. Check your connection and try again.");
    }
    setBusy(false);
  };
  return (
    <span className="inline-grid gap-1.5">
      <button type="button" className={className} onClick={open} disabled={busy} data-testid="button-manage-billing">
        {busy ? "Opening billing…" : label}
      </button>
      {msg && (
        <span role="status" className="text-xs text-muted-foreground" data-testid="manage-billing-msg">
          {msg} Or email <a href={`mailto:${email}?subject=${encodeURIComponent("My plan")}`} className="underline underline-offset-2">{email}</a> and we'll change or cancel your plan for you.
        </span>
      )}
    </span>
  );
}
