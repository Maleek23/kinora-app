import { useEffect, useState } from "react";
import { Download } from "lucide-react";
import { AdminBeta } from "./AdminBeta";
import { AdminExperiments } from "./AdminExperiments";
import { AdminChannels } from "./AdminChannels";
import { AdminRetention } from "./AdminRetention";
import { AdminEmails } from "./AdminEmails";
import { AdminReferrals } from "./AdminReferrals";
import { AdminAccounts, AdminGovernance, AdminOverview, AdminStepUp, useStepUp } from "./AdminFounder";
import { AdminCommunity } from "./AdminCommunity";

type EventName = "landing_view" | "open_kinora_click" | "first_look_applied" | "first_export" | "waitlist_signup" | "pack_download" | "plans_view" | "checkout_start" | "purchase_complete" | "feedback_sent"
  | "sign_up" | "export_prompt_view" | "export_prompt_click" | "plans_sheet_view" | "plans_sheet_click";
type Day = { day: string; visitors: number } & Record<EventName, number>;
type Growth = {
  days: number;
  events: EventName[];
  daily: Day[];
  totals: Record<EventName, number>;
  waitlist: { count: number; inRange: number; byDevice: Record<string, number> };
};

const LABELS: Record<EventName, string> = {
  landing_view: "Landing views",
  open_kinora_click: "Develop clicks",
  first_look_applied: "First look applied",
  first_export: "First export",
  waitlist_signup: "Waitlist sign-ups",
  pack_download: "LUT pack downloads",
  plans_view: "Plans page views",
  checkout_start: "Checkout starts",
  purchase_complete: "Purchases",
  feedback_sent: "Feedback sent",
  sign_up: "Sign-ups",
  export_prompt_view: "Export prompt shown",
  export_prompt_click: "Export prompt tapped",
  plans_sheet_view: "Plans sheet shown",
  plans_sheet_click: "Plans sheet tapped",
};
const DEVICE: Record<string, string> = { iphone: "iPhone", dji: "DJI", other: "Other" };
const RANGES = [7, 30, 90];

const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : "–");

/**
 * Admin (/admin): the plan's Monday numbers. Event counts per day, the funnel
 * from landing to first export, and the iPhone beta waitlist with CSV export.
 * The server checks ADMIN_EMAILS on every request; this page only reads.
 */
export default function Admin() {
  const { step, reload } = useStepUp();
  const [opened, setOpened] = useState(0);
  if (step && step.required && !step.ok) return <AdminStepUp onDone={() => { reload(); setOpened(n => n + 1); }} />;
  return <AdminBody key={opened} onClosed={reload} />;
}

function AdminBody({ onClosed }: { onClosed: () => void }) {
  const [days, setDays] = useState(30);
  const [data, setData] = useState<Growth | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    setError(null);
    fetch(`/api/admin/growth?days=${days}`, { credentials: "include" })
      .then(async r => {
        const body = await r.json().catch(() => ({}));
        if (!live) return;
        if (r.ok) setData(body as Growth);
        else if (r.status === 428) onClosed();
        else if (r.status === 404) setError("The growth numbers need Kinora's server. Open the live site to see them.");
        else setError(body?.error || `Couldn't load the numbers (${r.status}).`);
      })
      .catch(() => live && setError("No connection to the server."));
    return () => { live = false; };
  }, [days]);

  if (error) {
    return (
      <div className="max-w-xl" data-testid="admin-error">
        <p className="k-eyebrow">Admin</p>
        <h2 className="k-title mt-2">Growth</h2>
        <p className="k-lede">{error}</p>
      </div>
    );
  }
  if (!data) return <p className="k-lede" role="status">Loading the numbers…</p>;

  const t = data.totals;
  const recent = [...data.daily].reverse();
  const visitors = data.daily.reduce((a, d) => a + d.visitors, 0);

  return (
    <div className="max-w-5xl space-y-8" data-testid="admin-growth">
      <header className="k-page-head" style={{ marginBottom: 0 }}>
        <p className="k-eyebrow">Admin · first-party, anonymous</p>
        <h2 className="k-title">Growth</h2>
        <p className="k-lede">
          Counts from Kinora's own server: no third-party trackers and no personal data in events. Visitors who send
          Do Not Track or Global Privacy Control aren't counted, so these numbers are a floor.
        </p>
        <div className="flex flex-wrap items-center gap-2 pt-2" role="group" aria-label="Date range">
          {RANGES.map(r => (
            <button key={r} type="button" className={r === days ? "k-btn" : "k-btn-line"} aria-pressed={r === days} onClick={() => setDays(r)} data-testid={`admin-range-${r}`}>
              {r} days
            </button>
          ))}
        </div>
      </header>

      <AdminOverview />

      <AdminAccounts />

      <AdminCommunity />

      <AdminRetention />

      <AdminChannels />

      <AdminReferrals />

      <section aria-labelledby="admin-waitlist" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 id="admin-waitlist" className="k-section-title">iPhone beta waitlist</h3>
          <a className="k-btn-line" href="/api/admin/growth.csv?kind=waitlist" download data-testid="admin-csv-waitlist">
            <Download className="h-4 w-4" aria-hidden /> Waitlist CSV
          </a>
        </div>
        <div className="k-stat-grid">
          <div className="k-stat"><b data-testid="admin-waitlist-count">{data.waitlist.count}</b><span>on the list</span></div>
          <div className="k-stat"><b>{data.waitlist.inRange}</b><span>joined in the last {data.days} days</span></div>
          {Object.entries(DEVICE).map(([k, label]) => (
            <div key={k} className="k-stat"><b>{data.waitlist.byDevice[k] ?? 0}</b><span>shoot on {label}</span></div>
          ))}
        </div>
      </section>

      <AdminBeta />

      <AdminExperiments />

      <AdminEmails />

      <section aria-labelledby="admin-funnel" className="space-y-3">
        <h3 id="admin-funnel" className="k-section-title">Last {data.days} days</h3>
        <div className="k-stat-grid">
          <div className="k-stat"><b>{visitors}</b><span>visitor-days (anonymous IDs)</span></div>
          {data.events.map(n => (
            <div key={n} className="k-stat"><b data-testid={`admin-total-${n}`}>{t[n]}</b><span>{LABELS[n]}</span></div>
          ))}
        </div>
        <p className="home2-note">
          Landing → Develop click: {pct(t.open_kinora_click, t.landing_view)} · Develop click → first look: {pct(t.first_look_applied, t.open_kinora_click)} ·
          First look → first export: {pct(t.first_export, t.first_look_applied)} · First export → Plans sheet tap: {pct(t.plans_sheet_click, t.plans_sheet_view)} of sheets shown
        </p>
      </section>

      <AdminGovernance onSignOutAdmin={onClosed} />

      <section aria-labelledby="admin-daily" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 id="admin-daily" className="k-section-title">Per day (UTC)</h3>
          <a className="k-btn-line" href={`/api/admin/growth.csv?kind=events&days=${Math.max(days, 90)}`} download data-testid="admin-csv-events">
            <Download className="h-4 w-4" aria-hidden /> Events CSV
          </a>
        </div>
        <div className="k-table-wrap">
          <table className="k-table" data-testid="admin-daily-table">
            <caption className="sr-only">Event counts per day, most recent first</caption>
            <thead>
              <tr><th scope="col">Day</th><th scope="col">Visitors</th>{data.events.map(n => <th key={n} scope="col">{LABELS[n]}</th>)}</tr>
            </thead>
            <tbody>
              {recent.map(d => (
                <tr key={d.day}><th scope="row" style={{ fontWeight: 400 }}>{d.day}</th><td>{d.visitors}</td>{data.events.map(n => <td key={n}>{d[n]}</td>)}</tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
