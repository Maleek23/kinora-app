import { useEffect, useState } from "react";

interface Ref { id: number; referrerId: number; referredId: number; status: string; createdAt: string; paidAt: string | null; rewardedAt: string | null; note: string | null }
interface Data {
  enabled: boolean; cap: number;
  totals: { referrals: number; blocked: number; paid: number; rewarded: number; capped: number; failed: number };
  k: { windowDays: number; signups: number; referredSignups: number; referredPaid: number; signupK: number | null; paidK: number | null; keepAbove: number };
  referrals: Ref[];
}
const day = (s: string | null) => (s ? s.slice(0, 10) : "–");

/** Admin: referrals, paid conversions and the measured K-factor (keep the program if K ≥ 0.04 after 8 weeks). */
export function AdminReferrals() {
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = () => fetch("/api/admin/referrals", { credentials: "include" })
    .then(async r => { if (r.ok) setData(await r.json()); else setError(r.status === 404 ? "Referrals need Kinora's server." : `Couldn't load referrals (${r.status}).`); })
    .catch(() => setError("No connection to the server."));
  useEffect(() => { void load(); }, []);
  const retry = async (id: number) => { await fetch(`/api/admin/referrals/${id}/retry`, { method: "POST", credentials: "include" }).catch(() => {}); void load(); };
  const k = data?.k;
  return (
    <section aria-labelledby="admin-referrals" className="space-y-3" data-testid="admin-referrals">
      <h3 id="admin-referrals" className="k-section-title">Referrals · give a month, get a month</h3>
      {error && <p className="home2-note" role="alert">{error}</p>}
      {data && k && (
        <>
          <p className="home2-note">
            {data.enabled ? "On." : "Off (set REFERRALS_ON=true to start)."} Rewards only when the friend pays their first plan invoice; at most {data.cap} months a year per member.
            Keep the program if measured K stays at {k.keepAbove} or more after 8 weeks.
          </p>
          <div className="k-stat-grid">
            <div className="k-stat"><b data-testid="referrals-k">{k.signupK == null ? "–" : k.signupK.toFixed(3)}</b><span>K, last {k.windowDays} days ({k.referredSignups} referred of {k.signups} sign-ups)</span></div>
            <div className="k-stat"><b>{k.paidK == null ? "–" : k.paidK.toFixed(3)}</b><span>paid K ({k.referredPaid} referred friends paid)</span></div>
            <div className="k-stat"><b>{data.totals.referrals}</b><span>referrals in all</span></div>
            <div className="k-stat"><b>{data.totals.paid}</b><span>friends who paid</span></div>
            <div className="k-stat"><b>{data.totals.rewarded + data.totals.capped}</b><span>rewarded ({data.totals.capped} at the cap)</span></div>
            <div className="k-stat"><b>{data.totals.blocked}</b><span>blocked self-referrals</span></div>
          </div>
          {data.referrals.length > 0 && (
            <div className="k-table-wrap" style={{ maxHeight: 280, overflowY: "auto" }}>
              <table className="k-table">
                <caption className="sr-only">Recent referrals</caption>
                <thead><tr><th scope="col">#</th><th scope="col">Member</th><th scope="col">Friend</th><th scope="col">Status</th><th scope="col">Joined</th><th scope="col">Paid</th><th scope="col">Note</th></tr></thead>
                <tbody>
                  {data.referrals.map(r => (
                    <tr key={r.id}>
                      <td>{r.id}</td><td>user {r.referrerId}</td><td>user {r.referredId}</td>
                      <td>{r.status}{r.status === "reward_failed" && <> · <button type="button" className="underline" onClick={() => retry(r.id)}>retry</button></>}</td>
                      <td>{day(r.createdAt)}</td><td>{day(r.paidAt)}</td><td style={{ whiteSpace: "normal", textAlign: "left" }}>{r.note ?? ""}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </section>
  );
}
