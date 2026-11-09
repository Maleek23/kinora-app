import { hideWebPurchases } from "@/lib/native/platform";
import { useState } from "react";
import { Link, useLocation } from "wouter";
import { Check, Loader2 } from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { ONE_TIME, normalizeTier, type ProductId } from "@shared/tiers";
import { money, startOneTimeCheckout, useShop } from "@/lib/shop";

const PACKS: ProductId[] = ["pack_starter", "pack_cineprint"];

/** "5 files of about 66 MB, or everything in one (about 326 MB)" */
function sizeLine(id: ProductId): string {
  const files = ONE_TIME[id].files;
  const all = files.find(f => f.id === "all");
  const parts = files.filter(f => f.id !== "all");
  if (all) {
    const sizes = parts.map(f => f.sizeMb);
    return `${parts.length} zips, one per input (${Math.min(...sizes)}–${Math.max(...sizes)} MB each), or everything in one zip (about ${all.sizeMb} MB)`;
  }
  return parts.map(f => `${f.label} about ${f.sizeMb} MB`).join(" · ");
}

/**
 * The one-time products: the two LUT packs and (optionally) the Founder Pro
 * lifetime card with its live "X of 250 left". Used on Plans and Looks.
 * Checkout errors (e.g. a Price ID not set up yet) show inline; nothing is charged.
 */
export function PackCards(props: { founder?: boolean; testIdPrefix?: string }) {
  // No web purchases inside the iPhone app (App Store 3.1.1; see hideWebPurchases).
  if (hideWebPurchases()) return null;
  return <PackCardsInner {...props} />;
}

function PackCardsInner({ founder = true, testIdPrefix = "shop" }: { founder?: boolean; testIdPrefix?: string }) {
  const { user } = useAuth();
  const { data: shop } = useShop();
  const [, navigate] = useLocation();
  const [pending, setPending] = useState<ProductId | null>(null);
  const [error, setError] = useState<string | null>(null);
  const isPro = !!user && normalizeTier(user.tier) === "pro";
  const lifetimePro = !!(user as { lifetimePro?: boolean } | null)?.lifetimePro || !!shop?.lifetimePro;
  const owned = new Set(shop?.owned ?? []);

  const buy = async (id: ProductId) => {
    setError(null);
    if (!user) { navigate(`/auth?next=${encodeURIComponent(window.location.pathname)}`); return; }
    setPending(id);
    const r = await startOneTimeCheckout(id);
    if (!r.ok) { setError(r.error); setPending(null); }
  };

  const life = shop?.lifetime;
  const lifeState = life?.state ?? "open";

  return (
    <div className="space-y-4" data-testid={`${testIdPrefix}-packs`}>
      {error && (
        <div role="alert" data-testid={`${testIdPrefix}-checkout-error`} className="rounded-[var(--radius-card)] border border-border bg-card px-4 py-3 text-sm">
          {error}
        </div>
      )}
      <div className={`grid gap-5 ${founder ? "md:grid-cols-3" : "md:grid-cols-2"}`}>
        {PACKS.map(id => {
          const p = ONE_TIME[id];
          const has = owned.has(id);
          return (
            <article key={id} className="flex flex-col gap-3 rounded-[var(--radius-card)] border border-border bg-card p-6" data-testid={`${testIdPrefix}-card-${id}`}>
              <div className="flex items-baseline justify-between gap-2">
                <h3 className="k-section-title text-lg">{p.name}</h3>
                <span className="text-2xl tabular-nums" data-testid={`${testIdPrefix}-price-${id}`}>{money(p.price)}</span>
              </div>
              <p className="text-xs text-muted-foreground">One payment. Download it again whenever you need to.</p>
              <ul className="space-y-1.5 text-sm">
                {p.inside.map(line => (
                  <li key={line} className="flex items-start gap-2"><Check className="mt-0.5 h-4 w-4 shrink-0 text-[var(--k-safelight)]" aria-hidden /><span>{line}</span></li>
                ))}
              </ul>
              <dl className="grid gap-1 text-xs text-muted-foreground">
                <div><dt className="inline font-medium text-foreground">Cameras: </dt><dd className="inline">{p.cameras}</dd></div>
                <div><dt className="inline font-medium text-foreground">Download: </dt><dd className="inline">{sizeLine(id)}</dd></div>
              </dl>
              <p className="text-xs text-muted-foreground" data-testid={`${testIdPrefix}-texture-note-${id}`}>
                Texture isn't in LUTs: a LUT carries colour only. Add grain and halation in Kinora or on top in your editor.
              </p>
              <div className="mt-auto pt-2">
                {has || isPro ? (
                  <Link href="/downloads" className="k-btn-line w-full" data-testid={`${testIdPrefix}-open-downloads-${id}`}>
                    {has ? "In Your downloads" : "Included with Pro: download"}
                  </Link>
                ) : (
                  <button type="button" className="k-btn w-full" onClick={() => buy(id)} disabled={pending !== null} data-testid={`${testIdPrefix}-buy-${id}`}>
                    {pending === id && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
                    {user ? `Buy for ${money(p.price)}` : `Log in to buy · ${money(p.price)}`}
                  </button>
                )}
              </div>
            </article>
          );
        })}

        {founder && (
          <article className="flex flex-col gap-3 rounded-[var(--radius-card)] border border-foreground/60 bg-card p-6" data-testid={`${testIdPrefix}-card-pro_lifetime`} data-state={lifeState}>
            <div className="flex items-baseline justify-between gap-2">
              <h3 className="k-section-title text-lg">{ONE_TIME.pro_lifetime.name}</h3>
              <span className="text-2xl tabular-nums">{money(ONE_TIME.pro_lifetime.price)}</span>
            </div>
            <p className="k-eyebrow" data-testid={`${testIdPrefix}-lifetime-left`} aria-live="polite">
              {lifeState === "closed" ? "This offer has ended"
                : lifeState === "sold_out" ? `Sold out · all ${life?.cap ?? 250} gone`
                : life ? `${life.left} of ${life.cap} left` : "250 places"}
            </p>
            <ul className="space-y-1.5 text-sm">
              {ONE_TIME.pro_lifetime.inside.map(line => (
                <li key={line} className="flex items-start gap-2"><Check className="mt-0.5 h-4 w-4 shrink-0 text-[var(--k-safelight)]" aria-hidden /><span>{line}</span></li>
              ))}
            </ul>
            <p className="text-xs text-muted-foreground">
              {lifeState === "closed"
                ? "The Founder deal ended when the iPhone app launched. Pro is still available monthly or yearly."
                : "Ends at the App Store launch, or when 250 have gone, whichever comes first. In the iPhone app, Apple handles billing, so this deal is on the web only."}
            </p>
            <div className="mt-auto pt-2">
              {lifetimePro ? (
                <button type="button" className="k-btn-line w-full" disabled data-testid={`${testIdPrefix}-lifetime-owned`}>You're a Founder: Pro for life</button>
              ) : lifeState !== "open" ? (
                <button type="button" className="k-btn-line w-full" disabled data-testid={`${testIdPrefix}-lifetime-unavailable`}>{lifeState === "sold_out" ? "Sold out" : "Offer ended"}</button>
              ) : (
                <button type="button" className="k-btn w-full" onClick={() => buy("pro_lifetime")} disabled={pending !== null} data-testid={`${testIdPrefix}-buy-pro_lifetime`}>
                  {pending === "pro_lifetime" && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
                  {user ? `Become a Founder · ${money(ONE_TIME.pro_lifetime.price)}` : `Log in to buy · ${money(ONE_TIME.pro_lifetime.price)}`}
                </button>
              )}
            </div>
          </article>
        )}
      </div>
    </div>
  );
}
