import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Copy, Share2 } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { hideWebPurchases } from "@/lib/native/platform";
import { isPreviewBuild } from "@/lib/analytics";

type Me = { enabled: false } | { enabled: true; code: string; link: string; joined: number; paid: number; monthsThisYear: number; cap: number };

/**
 * Settings: "Give a month, get a month". Shown only when the server runs the
 * program (REFERRALS_ON) and never in the iPhone app, since the reward is a
 * month of a plan bought on the web.
 */
export function ReferralCard() {
  const hidden = hideWebPurchases() || isPreviewBuild();
  const { data } = useQuery<Me | null>({
    queryKey: ["/api/referrals/me"],
    enabled: !hidden,
    queryFn: async () => { try { const r = await fetch("/api/referrals/me", { credentials: "include" }); return r.ok ? r.json() : null; } catch { return null; } },
  });
  const [copied, setCopied] = useState(false);
  if (hidden || !data?.enabled) return null;
  const share = async () => {
    const text = "I develop my photos with Kinora. Join with my link and we both get a free month when you start a plan.";
    try {
      if (navigator.share) { await navigator.share({ title: "Kinora", text, url: data.link }); return; }
    } catch { /* cancelled: fall back to copy */ }
    try { await navigator.clipboard.writeText(data.link); setCopied(true); setTimeout(() => setCopied(false), 1500); } catch { /* select by hand */ }
  };
  return (
    <Card data-testid="referral-card">
      <CardHeader>
        <CardTitle>Give a month, get a month</CardTitle>
        <CardDescription>Share your link. When a friend joins with it and pays for their first plan, you both get a free month.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        <div className="flex flex-wrap items-center gap-2">
          <code className="min-w-0 flex-1 break-all rounded border border-border bg-background px-2 py-1.5" data-testid="referral-link">{data.link}</code>
          <button type="button" className="k-btn-line" onClick={async () => { try { await navigator.clipboard.writeText(data.link); setCopied(true); setTimeout(() => setCopied(false), 1500); } catch { /* select by hand */ } }}>
            <Copy className="h-4 w-4" aria-hidden /> {copied ? "Copied" : "Copy"}
          </button>
          <button type="button" className="k-btn" onClick={share}><Share2 className="h-4 w-4" aria-hidden /> Share</button>
        </div>
        <p className="text-muted-foreground">Your code: <b className="text-foreground">{data.code}</b> · {data.joined} joined · {data.paid} started a plan · {data.monthsThisYear} of {data.cap} free months earned this year.</p>
        <p className="text-xs text-muted-foreground">Rewards come only when your friend pays, never for sign-ups alone. <a href="/terms#referrals" className="underline">Referral terms</a>.</p>
      </CardContent>
    </Card>
  );
}
