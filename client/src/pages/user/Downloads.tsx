import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import { Download, Loader2 } from "lucide-react";
import { track } from "@/lib/analytics";
import { mb } from "@/lib/shop";

interface DownloadsData {
  items: {
    product: string; name: string; via: "purchase" | "pro"; purchasedAt: string | null; building: boolean;
    files: { id: string; label: string; hint: string; sizeMb: number; ready: boolean; bytes: number | null }[];
  }[];
  purchases: { product: string; name: string; createdAt: string; amountTotal: number | null; currency: string | null }[];
  lifetimePro: boolean;
  canBuild: boolean;
}

async function getDownloads(): Promise<DownloadsData | { error: string }> {
  try {
    const r = await fetch("/api/downloads", { credentials: "include" });
    const body = await r.json().catch(() => ({}));
    if (r.ok) return body as DownloadsData;
    if (r.status === 404) return { error: "Your downloads are on the live site. This preview has no server to keep purchases." };
    return { error: body.error || `Couldn't load your downloads (${r.status}).` };
  } catch {
    return { error: "No connection to the server. Check your connection and try again." };
  }
}

const paid = (a: number | null, c: string | null) => {
  if (a == null || !c) return "";
  try { return new Intl.NumberFormat("en-US", { style: "currency", currency: c.toUpperCase() }).format(a / 100); } catch { return ""; }
};

/**
 * Your downloads (/downloads): the packs this account owns or gets with Pro.
 * Each link goes to the server, which checks ownership before streaming the zip.
 */
export function DownloadsList({ compact = false }: { compact?: boolean }) {
  const { data, isLoading, refetch } = useQuery({ queryKey: ["/api/downloads"], queryFn: getDownloads, refetchInterval: (q) => {
    const d = q.state.data as DownloadsData | undefined;
    return d && "items" in d && d.items.some(i => i.building) ? 20_000 : false;
  } });
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);

  if (isLoading || !data) return <p className="k-lede" role="status">Loading your downloads…</p>;
  if ("error" in data) return <p className="k-lede" data-testid="downloads-error">{data.error}</p>;

  if (!data.items.length) {
    return (
      <div className="rounded-[var(--radius-card)] border border-border bg-card p-5 text-sm" data-testid="downloads-empty">
        <p className="font-medium">No packs on this account yet.</p>
        <p className="mt-1 text-muted-foreground">
          Packs you buy, and the ones Pro includes, appear here.<span data-web-purchase> See the packs on <Link href="/upgrade" className="underline">Plans</Link>.</span>
          Bought one with another email? Log in with that account.
        </p>
      </div>
    );
  }

  // Ask first (the server may answer "preparing"), then hand the browser the real link so the zip streams to disk.
  const get = async (product: string, file: string) => {
    setNote(null); setBusy(`${product}/${file}`);
    const url = `/api/downloads/${product}/${file}`;
    try {
      const r = await fetch(`${url}?check=1`, { credentials: "include" });
      if (r.ok) {
        track("pack_download");
        const a = document.createElement("a");
        a.href = url; a.download = ""; document.body.appendChild(a); a.click(); a.remove();
      } else {
        const body = await r.json().catch(() => ({}));
        setNote(body.error || `That download didn't start (${r.status}). Try again in a minute.`);
        if (r.status === 202) void refetch();
      }
    } catch {
      setNote("No connection to the server. Check your connection and try again.");
    }
    setBusy(null);
  };

  return (
    <div className="space-y-6" data-testid="downloads-list">
      {note && <div role="status" className="rounded-[var(--radius-card)] border border-border bg-card px-4 py-3 text-sm" data-testid="downloads-note">{note}</div>}
      {data.items.map(item => (
        <section key={item.product} className="space-y-3 rounded-[var(--radius-card)] border border-border bg-card p-5" data-testid={`downloads-item-${item.product}`} aria-labelledby={`dl-${item.product}`}>
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h3 id={`dl-${item.product}`} className="k-section-title">{item.name}</h3>
            <span className="text-xs text-muted-foreground">
              {item.via === "purchase" && item.purchasedAt ? `Bought ${new Date(item.purchasedAt).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}` : "Included with Pro"}
            </span>
          </div>
          {item.building && <p className="text-xs text-muted-foreground" role="status">Preparing on the server. This page checks again every 20 seconds.</p>}
          <ul className="divide-y divide-border">
            {item.files.map(f => {
              const key = `${item.product}/${f.id}`;
              return (
                <li key={f.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                  <span className="min-w-0 flex-1">
                    <b className="block text-sm font-medium">{f.label}</b>
                    <span className="block text-xs text-muted-foreground">{f.hint} · {mb(f.bytes, f.sizeMb)}</span>
                  </span>
                  <button type="button" className={f.id === "all" ? "k-btn" : "k-btn-line"} onClick={() => get(item.product, f.id)} disabled={busy !== null} data-testid={`download-${item.product}-${f.id}`}>
                    {busy === key ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Download className="h-4 w-4" aria-hidden />}
                    {f.id === "all" ? "Download all" : "Download"}
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
      {!compact && (
        <p className="text-xs text-muted-foreground">
          Not sure which file? Pick the input you shoot. The READ ME inside each zip has the install steps; see also{" "}
          <Link href="/resources/install-luts" className="underline">Install LUTs</Link>. For personal and commercial use in your own work;
          please don't resell or share the files (<Link href="/terms#licence" className="underline">licence</Link>).
        </p>
      )}
      {!compact && data.purchases.length > 0 && (
        <section aria-labelledby="dl-history" className="space-y-2">
          <h3 id="dl-history" className="k-section-title">Purchases</h3>
          <ul className="text-sm text-muted-foreground" data-testid="downloads-purchases">
            {data.purchases.map((p, i) => (
              <li key={i}>{p.name} · {new Date(p.createdAt).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}{paid(p.amountTotal, p.currency) ? ` · ${paid(p.amountTotal, p.currency)}` : ""}</li>
            ))}
          </ul>
          <p className="text-xs text-muted-foreground">Refunds within 14 days: see the <Link href="/refunds" className="underline">refund policy</Link>.</p>
        </section>
      )}
    </div>
  );
}

export default function Downloads() {
  return (
    <div className="max-w-3xl" data-testid="downloads-page">
      <header className="k-page-head">
        <p className="k-eyebrow">Your downloads</p>
        <h2 className="k-title">LUT packs</h2>
        <p className="k-lede">Download as often as you need. Each zip is checked against your account first.</p>
      </header>
      <DownloadsList />
    </div>
  );
}
