import { useCallback, useEffect, useMemo, useState } from "react";
import { Copy, Download } from "lucide-react";
import { buildUtmLink } from "@shared/attribution";

interface Row {
  channel: string; visits: number; signups: number; activations: number; firstExports: number; paid: number;
  revenueCents: number; spendCents: number; costPerSignup: number | null; overLimit: boolean;
}
interface Report { month: string; model: "first" | "last"; limit: number; rows: Row[]; totals: Row; channels: string[] }

const thisMonth = () => new Date().toISOString().slice(0, 7);
const usd = (c: number) => `$${(c / 100).toLocaleString("en-US", { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : "–");
const LABEL: Record<string, string> = { tiktok: "TikTok", youtube: "YouTube", seo: "Search (SEO)", hn: "Hacker News", producthunt: "Product Hunt", x: "X", direct: "Direct", unknown: "Unknown (DNT/GPC, unlinked)", other: "Other sites", referral: "Member referrals", email: "Email" };
const label = (c: string) => LABEL[c] ?? (c.startsWith("creator:") ? `Creator · ${c.slice(8)}` : c[0].toUpperCase() + c.slice(1));

/**
 * Admin: where sign-ups and money come from, per channel per month, with the
 * founder's spend and cost per sign-up (red above the limit, $2.75 by default:
 * what a sign-up is worth in the plan). Plus a UTM link builder for posts.
 */
export function AdminChannels() {
  const [month, setMonth] = useState(thisMonth());
  const [model, setModel] = useState<"first" | "last">("first");
  const [data, setData] = useState<Report | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState<string | null>(null);
  const [newChannel, setNewChannel] = useState("tiktok");

  const load = useCallback(() => {
    fetch(`/api/admin/channels?month=${month}&model=${model}`, { credentials: "include" })
      .then(async r => {
        const body = await r.json().catch(() => ({}));
        if (r.ok) { setData(body as Report); setError(null); }
        else setError(r.status === 404 ? "Channels need Kinora's server. Open the live site to see them." : body?.error || `Couldn't load channels (${r.status}).`);
      })
      .catch(() => setError("No connection to the server."));
  }, [month, model]);
  useEffect(load, [load]);

  const saveSpend = async (channel: string, value: string) => {
    const amount = Number(value || 0);
    if (!Number.isFinite(amount) || amount < 0) return;
    setSaving(channel);
    await fetch("/api/admin/channels/spend", { method: "POST", credentials: "include", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ month, channel, amount }) }).catch(() => {});
    setSaving(null);
    load();
  };
  const saveLimit = async (value: string) => {
    const v = Number(value);
    if (!Number.isFinite(v) || v <= 0) return;
    await fetch("/api/admin/channels/settings", { method: "POST", credentials: "include", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ signupCostLimit: v }) }).catch(() => {});
    load();
  };

  const t = data?.totals;
  return (
    <section aria-labelledby="admin-channels" className="space-y-3" data-testid="admin-channels">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h3 id="admin-channels" className="k-section-title">Channels</h3>
        <div className="flex flex-wrap items-center gap-2">
          <label className="text-sm">Month <input type="month" value={month} max={thisMonth()} onChange={e => e.target.value && setMonth(e.target.value)} className="ml-1 rounded border border-border bg-background px-2 py-1" data-testid="channels-month" /></label>
          <div role="group" aria-label="Credit to" className="flex gap-1">
            {(["first", "last"] as const).map(m => (
              <button key={m} type="button" className={m === model ? "k-btn" : "k-btn-line"} aria-pressed={m === model} onClick={() => setModel(m)}>{m === "first" ? "First touch" : "Last touch"}</button>
            ))}
          </div>
          <a className="k-btn-line" href={`/api/admin/channels.csv?month=${month}&model=${model}`} download><Download className="h-4 w-4" aria-hidden /> CSV</a>
        </div>
      </div>
      <p className="home2-note">
        What happened in {month} (UTC), credited to each visitor's {model === "first" ? "first" : "latest"} channel. Activation = first look applied; paid = first payment this month.
        Enter what you spent on each channel; cost per sign-up turns red above the limit. Do Not Track / GPC visitors are counted only as "Unknown".
      </p>
      {error && <p className="home2-note" role="alert">{error}</p>}
      {data && (
        <>
          <div className="k-table-wrap">
            <table className="k-table" data-testid="channels-table">
              <caption className="sr-only">Channels for {month}</caption>
              <thead>
                <tr>
                  <th scope="col">Channel</th><th scope="col">Visits</th><th scope="col">Sign-ups</th><th scope="col">Activations</th><th scope="col">First exports</th>
                  <th scope="col">Paid</th><th scope="col">Revenue</th><th scope="col">Spend ($)</th><th scope="col">Cost / sign-up</th>
                </tr>
              </thead>
              <tbody>
                {data.rows.length === 0 && <tr><td colSpan={9} style={{ textAlign: "left" }}>No visits recorded for {month} yet.</td></tr>}
                {data.rows.map(r => (
                  <tr key={r.channel} data-testid={`channel-row-${r.channel}`}>
                    <th scope="row" style={{ fontWeight: 400 }}>{label(r.channel)}</th>
                    <td data-testid={`channel-${r.channel}-visits`}>{r.visits}</td>
                    <td data-testid={`channel-${r.channel}-signups`}>{r.signups} <span className="text-muted-foreground">{pct(r.signups, r.visits)}</span></td>
                    <td data-testid={`channel-${r.channel}-activations`}>{r.activations}</td>
                    <td data-testid={`channel-${r.channel}-exports`}>{r.firstExports}</td>
                    <td data-testid={`channel-${r.channel}-paid`}>{r.paid}</td>
                    <td>{usd(r.revenueCents)}</td>
                    <td>
                      <input type="number" min={0} step="0.01" inputMode="decimal" aria-label={`Spend on ${label(r.channel)} in ${month}`} defaultValue={r.spendCents ? (r.spendCents / 100).toFixed(2) : ""}
                        key={`${month}-${r.channel}-${r.spendCents}`} onBlur={e => { if (Math.round(Number(e.target.value || 0) * 100) !== r.spendCents) void saveSpend(r.channel, e.target.value); }}
                        className="w-20 rounded border border-border bg-background px-1 py-0.5 text-right" disabled={saving === r.channel} data-testid={`channel-${r.channel}-spend`} />
                    </td>
                    <td data-testid={`channel-${r.channel}-cps`} data-over={r.overLimit ? "1" : "0"} style={r.overLimit ? { color: "hsl(0 72% 50%)", fontWeight: 600 } : undefined}>
                      {r.costPerSignup != null ? `$${r.costPerSignup.toFixed(2)}` : r.overLimit ? "no sign-ups" : "–"}{r.overLimit ? " ▲" : ""}
                    </td>
                  </tr>
                ))}
              </tbody>
              {t && (
                <tfoot>
                  <tr>
                    <th scope="row">Total</th><td>{t.visits}</td><td>{t.signups} <span className="text-muted-foreground">{pct(t.signups, t.visits)}</span></td><td>{t.activations} <span className="text-muted-foreground">{pct(t.activations, t.signups)}</span></td>
                    <td>{t.firstExports}</td><td>{t.paid}</td><td>{usd(t.revenueCents)}</td><td>{usd(t.spendCents)}</td>
                    <td style={t.overLimit ? { color: "hsl(0 72% 50%)", fontWeight: 600 } : undefined}>{t.costPerSignup != null ? `$${t.costPerSignup.toFixed(2)}` : "–"}</td>
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
          <div className="flex flex-wrap items-center gap-3 text-sm">
            <label>Spend on another channel:{" "}
              <select value={newChannel} onChange={e => setNewChannel(e.target.value)} className="rounded border border-border bg-background px-2 py-1">
                {data.channels.filter(c => !data.rows.some(r => r.channel === c)).map(c => <option key={c} value={c}>{label(c)}</option>)}
              </select>
            </label>
            <input type="number" min={0} step="0.01" placeholder="$" aria-label="Amount" className="w-24 rounded border border-border bg-background px-2 py-1" onKeyDown={e => { if (e.key === "Enter") void saveSpend(newChannel, (e.target as HTMLInputElement).value); }} onBlur={e => e.target.value && saveSpend(newChannel, e.target.value)} />
            <label>Red above $<input type="number" min={0.01} step="0.05" defaultValue={data.limit} key={data.limit} onBlur={e => Number(e.target.value) !== data.limit && saveLimit(e.target.value)} className="ml-1 w-20 rounded border border-border bg-background px-2 py-1" aria-label="Cost per sign-up limit in dollars" data-testid="channels-limit" /> per sign-up</label>
          </div>
        </>
      )}
      <UtmBuilder />
    </section>
  );
}

const SOURCES = ["tiktok", "instagram", "youtube", "reddit", "x", "producthunt", "hn", "email", "creator"];

function UtmBuilder() {
  const [base, setBase] = useState(() => `${window.location.origin}/welcome`);
  const [source, setSource] = useState("tiktok");
  const [medium, setMedium] = useState("social");
  const [campaign, setCampaign] = useState("");
  const [content, setContent] = useState("");
  const [ref, setRef] = useState("");
  const [copied, setCopied] = useState(false);
  const link = useMemo(() => {
    try { return buildUtmLink(base, { source: source === "creator" ? (ref || "creator") : source, medium: source === "creator" ? "affiliate" : medium, campaign, content, ref: source === "creator" ? ref : undefined }); }
    catch { return ""; }
  }, [base, source, medium, campaign, content, ref]);
  const input = "w-full rounded border border-border bg-background px-2 py-1";
  return (
    <div className="space-y-2 rounded-[var(--radius-card)] border border-border bg-card p-3" data-testid="utm-builder">
      <b className="text-sm">Link builder for your posts</b>
      <div className="grid gap-2 text-sm sm:grid-cols-3">
        <label className="sm:col-span-3">Page <input className={input} value={base} onChange={e => setBase(e.target.value)} data-testid="utm-base" /></label>
        <label>Where it's posted <select className={input} value={source} onChange={e => setSource(e.target.value)} data-testid="utm-source">{SOURCES.map(s => <option key={s} value={s}>{s === "creator" ? "creator / affiliate" : label(s)}</option>)}</select></label>
        {source === "creator"
          ? <label>Creator code <input className={input} value={ref} onChange={e => setRef(e.target.value)} placeholder="e.g. mayashoots" data-testid="utm-ref" /></label>
          : <label>Kind <select className={input} value={medium} onChange={e => setMedium(e.target.value)}>{["social", "video", "post", "bio", "comment", "email", "paid"].map(m => <option key={m}>{m}</option>)}</select></label>}
        <label>Campaign <input className={input} value={campaign} onChange={e => setCampaign(e.target.value)} placeholder="e.g. tokyo-film" data-testid="utm-campaign" /></label>
        <label className="sm:col-span-3">Post (optional) <input className={input} value={content} onChange={e => setContent(e.target.value)} placeholder="e.g. short-14-k1-night" /></label>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <code className="min-w-0 flex-1 break-all rounded bg-background px-2 py-1 text-xs" data-testid="utm-link">{link || "Enter a full page address, like https://kinorafilm.com/welcome"}</code>
        <button type="button" className="k-btn-line" disabled={!link} onClick={async () => { try { await navigator.clipboard.writeText(link); setCopied(true); setTimeout(() => setCopied(false), 1500); } catch { /* select it by hand */ } }}>
          <Copy className="h-4 w-4" aria-hidden /> {copied ? "Copied" : "Copy"}
        </button>
      </div>
    </div>
  );
}
