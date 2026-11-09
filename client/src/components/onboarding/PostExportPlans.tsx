import { useEffect, useRef, useState } from "react";
import { useLocation } from "wouter";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { useAuth } from "@/hooks/use-auth";
import { isPreviewBuild, track } from "@/lib/analytics";
import { hideWebPurchases } from "@/lib/native/platform";
import { installOnboarding, syncLocalProgress } from "@/lib/onboarding";
import { TIER_CONFIG, annualSavingPercent, normalizeTier } from "@shared/tiers";

const GAP_MS = 14 * 86400000;
const LOCAL_KEY = "kinora.plansSheetAt";
const money = (v: number) => (Number.isInteger(v) ? `$${v}` : `$${v.toFixed(2)}`);

function localDue(): boolean {
  try { const t = Number(localStorage.getItem(LOCAL_KEY) || 0); return !t || Date.now() - t >= GAP_MS; } catch { return true; }
}
function markLocal() { try { localStorage.setItem(LOCAL_KEY, String(Date.now())); } catch { /* blocked */ } }

/**
 * After a successful export, a gentle Plans sheet with the yearly plan first.
 * Shown at most once per account (or per browser when signed out) every 14
 * days, never to paying accounts, never in the iPhone app (hideWebPurchases)
 * and never in the offline preview. Dismissible: "Not now", Esc or a tap outside.
 * Mounted once in App, it also installs the onboarding listeners.
 */
export function PostExportPlans() {
  const { user } = useAuth();
  const [, navigate] = useLocation();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const userRef = useRef(user);
  userRef.current = user;

  useEffect(() => { installOnboarding(); }, []);
  // Ticks done before signing in on this browser count for the account.
  useEffect(() => { if (user?.id) syncLocalProgress(); }, [user?.id]);

  useEffect(() => {
    let timer: number | undefined;
    const onExported = () => {
      if (hideWebPurchases() || isPreviewBuild()) return;
      const u = userRef.current;
      if (u && normalizeTier(u.tier) !== "free") return;
      // Let the download start first.
      window.clearTimeout(timer);
      timer = window.setTimeout(async () => {
        if (u) {
          try {
            const r = await fetch("/api/progress", { credentials: "include" });
            const p = r.ok ? await r.json() : null;
            if (!p?.plansSheetDue) return;
            void fetch("/api/progress/plans-sheet", { method: "POST", credentials: "include" }).catch(() => {});
          } catch { return; }
        } else {
          if (!localDue()) return;
        }
        markLocal();
        setError(null);
        setOpen(true);
        track("plans_sheet_view");
      }, 1200);
    };
    window.addEventListener("kinora:exported", onExported);
    return () => { window.removeEventListener("kinora:exported", onExported); window.clearTimeout(timer); };
  }, []);

  const choose = async (plan: "plus_yearly" | "pro_yearly" | "plus_monthly") => {
    track("plans_sheet_click");
    setError(null);
    if (!user) { setOpen(false); navigate(`/auth?next=${encodeURIComponent("/upgrade?billing=year")}`); return; }
    setBusy(plan);
    try {
      track("checkout_start");
      const res = await fetch("/api/create-checkout-session", { method: "POST", credentials: "include", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ plan }) });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.url) { window.location.href = data.url; return; }
      setError(data.error || "Checkout couldn't start. No payment was taken.");
    } catch {
      setError("We couldn't reach the server. No payment was taken.");
    } finally {
      setBusy(null);
    }
  };

  const plus = TIER_CONFIG.plus, pro = TIER_CONFIG.pro;
  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetContent side="bottom" className="mx-auto max-h-[90dvh] max-w-lg overflow-y-auto rounded-t-2xl pb-[calc(env(safe-area-inset-bottom)_+_24px)]" data-testid="plans-sheet" aria-describedby="plans-sheet-desc">
        <SheetHeader className="text-left">
          <SheetTitle>Exported. Keep developing?</SheetTitle>
          <SheetDescription id="plans-sheet-desc">
            Free stays free. Plus opens every look and full-resolution exports; Pro adds log and Resolve exports and both LUT packs.
          </SheetDescription>
        </SheetHeader>
        <div className="mt-4 grid gap-3">
          <button type="button" className="rounded-[var(--radius-card)] border-2 border-[var(--k-safelight,hsl(var(--primary)))] bg-card p-4 text-left" onClick={() => choose("plus_yearly")} disabled={!!busy} data-testid="plans-sheet-yearly">
            <span className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Yearly · {annualSavingPercent("plus")}% less than monthly</span>
            <b className="mt-1 block text-base">Plus, {money(plus.priceYearly)} a year</b>
            <span className="block text-sm text-muted-foreground">{money(Math.round((plus.priceYearly / 12) * 100) / 100)} a month, billed once a year{busy === "plus_yearly" ? " · opening checkout…" : ""}</span>
          </button>
          <button type="button" className="rounded-[var(--radius-card)] border border-border bg-card p-4 text-left" onClick={() => choose("pro_yearly")} disabled={!!busy} data-testid="plans-sheet-pro-yearly">
            <b className="block text-sm">Pro, {money(pro.priceYearly)} a year</b>
            <span className="block text-xs text-muted-foreground">Log and Resolve exports, both LUT packs included{busy === "pro_yearly" ? " · opening checkout…" : ""}</span>
          </button>
          <button type="button" className="text-left text-sm underline underline-offset-4 text-muted-foreground" onClick={() => choose("plus_monthly")} disabled={!!busy} data-testid="plans-sheet-monthly">
            Or Plus monthly, {money(plus.priceMonthly)} a month
          </button>
          {error && <p className="text-sm text-destructive" role="alert" data-testid="plans-sheet-error">{error}</p>}
          <div className="mt-1 flex items-center justify-between gap-3">
            <button type="button" className="k-btn-line" onClick={() => setOpen(false)} data-testid="plans-sheet-dismiss">Not now</button>
            <button type="button" className="text-sm underline underline-offset-4" onClick={() => { setOpen(false); navigate("/upgrade?billing=year"); }}>Compare plans</button>
          </div>
        </div>
      </SheetContent>
    </Sheet>
  );
}
