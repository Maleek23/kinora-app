import { useEffect, useState } from "react";

interface Rate { returned: number; eligible: number }
interface Row { week: string; signups: number; exportedDay1: number; week1: Rate; week4: Rate }
interface Report { rows: Row[]; totals: Omit<Row, "week">; active: { today: number; last7: number; last28: number } }

const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : "–");
const rate = (r: Rate, signups: number) =>
  r.eligible ? `${pct(r.returned, r.eligible)} (${r.returned}/${r.eligible})` : signups ? "too soon" : "–";
const weekLabel = (w: string) => new Date(w + "T00:00:00Z").toLocaleDateString(undefined, { day: "numeric", month: "short", timeZone: "UTC" });

/**
 * Admin: do people stay? By sign-up week: who exported something on day one,
 * and who came back in week 1 (days 1-7) and week 4 (days 22-28). Admin
 * accounts are left out. A week's rate fills in once its window has passed.
 */
export function AdminRetention() {
  const [data, setData] = useState<Report | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    fetch("/api/admin/retention", { credentials: "include" })
      .then(async (r) => {
        const body = await r.json().catch(() => ({}));
        if (r.ok) setData(body as Report);
        else setError(r.status === 404 ? "Retention needs Kinora's server. Open the live site to see it." : body?.error || `Couldn't load retention (${r.status}).`);
      })
      .catch(() => setError("No connection to the server."));
  }, []);

  const t = data?.totals;
  return (
    <section aria-labelledby="admin-retention" className="space-y-3" data-testid="admin-retention">
      <h3 id="admin-retention" className="k-section-title">Retention</h3>
      <p className="text-sm text-[var(--k-muted,#8a8a8a)]">
        Do people stay? Day 1 = exported something within 24 hours of signing up. Week 1 and week 4 = came back on any day in days 1–7 and 22–28. Good early targets: half export on day 1, a third back in week 1, a fifth in week 4.
      </p>
      {error && <p role="alert" className="text-sm text-red-400">{error}</p>}
      {data && (
        <>
          <div className="grid grid-cols-3 gap-2" data-testid="retention-active">
            {([["Active today", data.active.today], ["Last 7 days", data.active.last7], ["Last 28 days", data.active.last28]] as const).map(([k, v]) => (
              <div key={k} className="rounded-lg border border-white/10 p-3">
                <div className="text-xs opacity-70">{k}</div>
                <div className="text-2xl font-semibold tabular-nums">{v}</div>
              </div>
            ))}
          </div>
          <div className="k-table-wrap">
            <table className="k-table" data-testid="retention-table">
              <thead><tr><th>Signed up (week of)</th><th>Sign-ups</th><th>Exported on day 1</th><th>Back in week 1</th><th>Back in week 4</th></tr></thead>
              <tbody>
                {data.rows.length === 0 && <tr><td colSpan={5}>No sign-ups in the last 12 weeks yet (admin accounts aren't counted).</td></tr>}
                {data.rows.map((r) => (
                  <tr key={r.week}>
                    <td>{weekLabel(r.week)}</td>
                    <td className="tabular-nums">{r.signups}</td>
                    <td className="tabular-nums">{pct(r.exportedDay1, r.signups)} ({r.exportedDay1})</td>
                    <td className="tabular-nums">{rate(r.week1, r.signups)}</td>
                    <td className="tabular-nums">{rate(r.week4, r.signups)}</td>
                  </tr>
                ))}
              </tbody>
              {t && data.rows.length > 0 && (
                <tfoot><tr>
                  <th>All 12 weeks</th><th className="tabular-nums">{t.signups}</th>
                  <th className="tabular-nums">{pct(t.exportedDay1, t.signups)} ({t.exportedDay1})</th>
                  <th className="tabular-nums">{rate(t.week1, t.signups)}</th>
                  <th className="tabular-nums">{rate(t.week4, t.signups)}</th>
                </tr></tfoot>
              )}
            </table>
          </div>
        </>
      )}
    </section>
  );
}
