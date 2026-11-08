import { useEffect, useState } from "react";
import { Link } from "wouter";
import { CheckCircle2, Loader2 } from "lucide-react";
import { queryClient } from "@/lib/queryClient";
import { track } from "@/lib/analytics";
import { ONE_TIME, isProductId } from "@shared/tiers";
import { DownloadsList } from "./Downloads";

const DONE_KEY = "kinora.purchase.";

/**
 * After Stripe Checkout (/purchase/success?session_id=…&product=…).
 * Waits until the server has recorded the purchase (the webhook, or the
 * server reading the session from Stripe), then shows the downloads, or Pro
 * for the Founder deal. purchase_complete is counted once per checkout.
 */
export default function PurchaseSuccess() {
  const q = new URLSearchParams(window.location.search);
  const sessionId = q.get("session_id") ?? "";
  const productParam = q.get("product");
  const [state, setState] = useState<"waiting" | "done" | "slow" | "error">("waiting");
  const [product, setProduct] = useState(isProductId(productParam) ? productParam : null);

  useEffect(() => {
    if (!sessionId) { setState("error"); return; }
    let live = true, tries = 0;
    const check = async () => {
      tries++;
      try {
        const r = await fetch(`/api/purchases/session/${encodeURIComponent(sessionId)}`, { credentials: "include" });
        const body = await r.json().catch(() => ({}));
        if (!live) return;
        if (r.ok && body.recorded) {
          if (isProductId(body.product)) setProduct(body.product);
          setState("done");
          try {
            if (localStorage.getItem(DONE_KEY + sessionId) !== "1") { track("purchase_complete"); localStorage.setItem(DONE_KEY + sessionId, "1"); }
          } catch { track("purchase_complete"); }
          void queryClient.invalidateQueries({ queryKey: ["/api/user"] });
          void queryClient.invalidateQueries({ queryKey: ["/api/shop"] });
          void queryClient.invalidateQueries({ queryKey: ["/api/downloads"] });
          return;
        }
        if (r.status === 400 || r.status === 404) { setState("error"); return; }
      } catch { /* keep trying */ }
      if (tries === 8) setState("slow");
      if (tries < 40) setTimeout(check, tries < 8 ? 1500 : 5000);
    };
    void check();
    return () => { live = false; };
  }, [sessionId]);

  const p = product ? ONE_TIME[product] : null;
  const lifetime = p?.kind === "lifetime";

  return (
    <div className="max-w-3xl space-y-6" data-testid="purchase-success" data-state={state}>
      <header className="k-page-head" style={{ marginBottom: 0 }}>
        <p className="k-eyebrow">Thank you</p>
        <h2 className="k-title">
          {state === "done" ? (lifetime ? "You're a Founder. Pro is yours for life." : `${p?.name ?? "Your pack"} is ready.`) : "Payment received"}
        </h2>
        <p className="k-lede">
          {state === "done"
            ? lifetime
              ? "Your account now has every Pro feature, with nothing to renew. Both LUT packs are included below."
              : "Download it below whenever you like. It stays in Your downloads, in Settings."
            : state === "error"
              ? "We couldn't find this checkout. If you paid, your purchase is still safe: open Your downloads, or email support with your receipt."
              : state === "slow"
                ? "Stripe is taking a little longer than usual to confirm. You can wait here or come back later: your purchase will be in Your downloads."
                : "We're confirming your payment with Stripe. This usually takes a few seconds."}
        </p>
      </header>

      {state === "waiting" || state === "slow" ? (
        <p className="flex items-center gap-2 text-sm text-muted-foreground" role="status"><Loader2 className="h-4 w-4 animate-spin" aria-hidden /> Confirming…</p>
      ) : state === "done" ? (
        <>
          <p className="flex items-center gap-2 text-sm" role="status"><CheckCircle2 className="h-4 w-4 text-[var(--k-safelight)]" aria-hidden /> {lifetime ? "Founder Pro lifetime is active." : "Purchase saved to your account."}</p>
          <DownloadsList compact />
        </>
      ) : null}

      <div className="flex flex-wrap gap-3">
        <Link href="/downloads" className="k-btn-line" data-testid="purchase-open-downloads">Your downloads</Link>
        <Link href="/resources/install-luts" className="k-btn-line">How to install LUTs</Link>
        <Link href="/lab" className="k-btn-line">Develop a photo</Link>
      </div>
      <p className="text-xs text-muted-foreground">
        Need a receipt or changed your mind? Ask within 14 days: see the <Link href="/refunds" className="underline">refund policy</Link>.
      </p>
    </div>
  );
}
